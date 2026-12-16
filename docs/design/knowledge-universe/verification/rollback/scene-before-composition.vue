<template>
  <div
    ref="containerRef"
    class="universe-scene"
    :data-renderer="renderBackend"
    :data-level="level"
    :data-scene-level="sceneLevel"
    :data-pick-count="labels.length"
    data-test="universe-scene"
  >
    <canvas ref="canvasRef" class="universe-scene__canvas" :aria-label="t('learning.universe.universeTitle')" />
    <UniverseNodeOverlay :nodes="labels" @select="onOverlaySelect" />
    <UniverseHud
      :title="title"
      :progress="progressText"
      :action-label="actionLabel"
      :action-topic-id="currentTopicId"
      @back="emit('back')"
      @reset="resetCamera"
      @action="onAction"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'UniverseScene' })
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AmbientLight, DirectionalLight, HemisphereLight, LineSegments, Mesh, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, type Object3D } from 'three'
import { CameraController } from '../scene3d/OrbitCameraController'
import type { SceneRenderer } from '../scene3d/useSceneLifecycle'
import { loadUniverseAssets, type UniverseAssetSet } from './UniverseAssets'
import type { WebGPURenderer } from 'three/webgpu'
import { useSceneLifecycle } from '../scene3d/useSceneLifecycle'
import { useReducedMotion } from '@/composables/useReducedMotion'
import { buildUniverseScene, disposeScene, type UniverseSceneLevel } from './UniverseSceneBuilder'
import type { UniverseModel } from './universeData'
import UniverseHud from './UniverseHud.vue'
import UniverseNodeOverlay, { type UniverseNodeLabel } from './UniverseNodeOverlay.vue'

const props = defineProps<{
  model: UniverseModel
  level: UniverseSceneLevel
  focusId?: string
  title: string
  progressText: string
  actionLabel: string
  currentTopicId?: string
}>()

const emit = defineEmits<{
  'select-subject': [subject: string]
  'select-island': [familyId: string]
  'select-stage': [stageId: string]
  'start-topic': [topicId: string]
  back: []
  'renderer-state': [backend: 'webgpu' | 'webgl2' | 'unavailable']
}>()

const { t } = useI18n()
const reducedMotion = useReducedMotion()
const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const renderBackend = ref<'webgpu' | 'webgl2' | 'unavailable'>('unavailable')
const sceneLevel = ref<'universe' | 'planet' | 'island' | 'none'>('none')
let assets: UniverseAssetSet | null = null
const lifecycle = useSceneLifecycle()
const labels = ref<UniverseNodeLabel[]>([])
const DRAG_THRESHOLD = 10
const LABEL_REFRESH_INTERVAL = 100
const STABLE_FRAME_WINDOW_MS = 2000
const MAX_STABLE_FRAME_MS = 250
const MOBILE_PIXEL_RATIO_CAP = 1

function getPixelRatio(): number {
  const coarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
  return Math.min(window.devicePixelRatio, coarsePointer ? MOBILE_PIXEL_RATIO_CAP : 2)
}
let lastLabelRefreshAt = 0

let world: ReturnType<typeof buildUniverseScene> | null = null
let renderSceneRef: Scene | null = null
let renderer: WebGPURenderer | null = null
let cameraController: CameraController | null = null
let generation = 0
let navigationGeneration = 0
let pointerStart: { x: number; y: number } | null = null
let mounted = false
const frameTimes: number[] = []
const stableFrameTimes: number[] = []
let lastFrameAt = 0
let stableWindowStartAt = 0
let mountCount = 0
let disposeCount = 0

interface UniverseMetrics {
  backend: string
  frameTimes: number[]
  stableFrameTimes: number[]
  drawCalls: number
  triangles: number
  memory: { geometries: number; textures: number; total: number }
  mountCount: number
  disposeCount: number
}

function recordFrameTime(now: number): void {
  if (lastFrameAt <= 0) {
    lastFrameAt = now
    return
  }
  const duration = now - lastFrameAt
  lastFrameAt = now
  frameTimes.push(duration)
  if (frameTimes.length > 120) frameTimes.shift()
  if (stableWindowStartAt === 0) stableWindowStartAt = now
  if (duration > MAX_STABLE_FRAME_MS) {
    stableFrameTimes.length = 0
    stableWindowStartAt = now
    return
  }
  if (now - stableWindowStartAt >= STABLE_FRAME_WINDOW_MS) {
    stableFrameTimes.length = 0
    stableWindowStartAt = now
  }
  stableFrameTimes.push(duration)
}

function publishMetrics(): void {
  if (!import.meta.env.DEV || !renderer) return
  const info = renderer.info as {
    render: { drawCalls: number; triangles: number }
    memory: { geometries: number; textures: number; total: number }
  }
  const drawCalls = info.render.drawCalls
  const triangles = info.render.triangles
  const metrics: UniverseMetrics = {
    backend: renderBackend.value,
    frameTimes: frameTimes.slice(-120),
    stableFrameTimes: [...stableFrameTimes],
    drawCalls,
    triangles,
    memory: {
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      total: info.memory.total,
    },
    mountCount,
    disposeCount,
  }
  ;(window as unknown as { __universeMetrics?: UniverseMetrics }).__universeMetrics = metrics
}

function emitRendererState(): void {
  emit('renderer-state', renderBackend.value)
}

function labelFor(obj: Object3D): string {
  const raw = String(obj.userData.displayName ?? obj.userData.subject ?? obj.userData.islandId ?? obj.userData.stageId ?? '')
  const key = `learning.castle3d.landmark.${raw}`
  const translated = t(key)
  const stageKey = `learning.universe.stageDifficulty`
  const base = raw.startsWith('stage-')
    ? t(stageKey, { difficulty: raw.slice('stage-'.length) })
    : translated === key && props.level === 'planet'
      ? t(`learning.domains.${raw}`, raw)
      : translated === key ? raw : translated
  const type = String(obj.userData.type ?? '')
  if (type !== 'planet' || !obj.userData.level) return base
  return `${base} Lv.${String(obj.userData.level)}`
}

function labelState(obj: Object3D): UniverseNodeLabel['status'] {
  const state = obj.userData.visualState
  return state === 'mastered' || state === 'learning' || state === 'review' || state === 'locked'
    ? state
    : 'available'
}

function maybeRefreshLabels(): void {
  const now = performance.now()
  if (now - lastLabelRefreshAt < LABEL_REFRESH_INTERVAL) return
  lastLabelRefreshAt = now
  refreshLabels()
}

const MAX_LABEL_SHIFT_X = 56
const MAX_LABEL_SHIFT_Y = 60

function screenXForFallback(index: number, width: number, _height: number): number {
  return index % 2 === 0 ? 72 : width - 72
}

function screenYForFallback(index: number, _width: number, height: number): number {
  return 170 + Math.floor(index / 2) * ((height - 310) / 3)
}

function refreshLabels(): void {
  if (!world || !camera || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const useFallbackLabels = props.level === 'universe' && world.pickTargets.length > 8
  const candidates = world.pickTargets.map((target, index) => {
    const anchor = target.getWorldPosition(new Vector3())
    const projected = anchor.clone().project(camera as PerspectiveCamera)
    const bottom = anchor.clone()
    bottom.y -= props.level === 'universe' ? 3.1 : 1.1
    const bottomProjected = bottom.project(camera as PerspectiveCamera)
    return {
      id: `n-${index}`,
      targetId: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? ''),
      subject: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? ''),
      label: labelFor(target),
      status: labelState(target),
      glyph: String(target.userData.glyph ?? '•'),
      screenX: (projected.x * 0.5 + 0.5) * rect.width,
      screenY: (-projected.y * 0.5 + 0.5) * rect.height,
      labelScreenX: (bottomProjected.x * 0.5 + 0.5) * rect.width,
      labelScreenY: (-bottomProjected.y * 0.5 + 0.5) * rect.height + (props.level === 'universe' ? 26 : props.level === 'planet' ? 24 : props.level === 'island' ? 28 : 16),
      fallbackScreenX: screenXForFallback(index, rect.width, rect.height),
      fallbackScreenY: screenYForFallback(index, rect.width, rect.height),
    }
  }).map((label) => ({
    ...label,
    labelScreenX: Math.max(4, Math.min(rect.width - 4, label.labelScreenX)),
    labelScreenY: Math.max(40, Math.min(rect.height - 40, label.labelScreenY)),
  }))
    .filter((label) => Number.isFinite(label.labelScreenX) && Number.isFinite(label.labelScreenY))
    .sort((a, b) => (props.level === 'universe' ? a.labelScreenY - b.labelScreenY : b.screenY - a.screenY))
    .slice(0, props.level === 'universe' ? (useFallbackLabels ? 12 : 8) : 12)
  const placed: UniverseNodeLabel[] = []
  for (const label of candidates) {
    let labelX = useFallbackLabels ? label.fallbackScreenX : label.labelScreenX
    let y = useFallbackLabels ? label.fallbackScreenY : label.labelScreenY
    if (props.level === 'universe' && !useFallbackLabels) {
      const candidatesX = [0, 34, -34, 74, -74]
      const candidatesY = [0, -18, 18, -42, 42]
      for (const dy of candidatesY) {
        for (const dx of candidatesX) {
          const candidateX = label.labelScreenX + dx
          const candidateY = label.labelScreenY + dy
          if (candidateY < 108 || candidateY > rect.height - 92) continue
          if (placed.some((other) => Math.abs(other.screenX - candidateX) < 76 && Math.abs(other.screenY - candidateY) < 50)) continue
          labelX = candidateX
          y = candidateY
          break
        }
        if (y !== label.labelScreenY) break
      }
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const collides = placed.some((other) => Math.abs(other.screenX - labelX) < 76 && Math.abs(other.screenY - y) < 50)
      if (!collides) break
      labelX = Math.max(label.labelScreenX - MAX_LABEL_SHIFT_X, Math.min(label.labelScreenX + MAX_LABEL_SHIFT_X, labelX + (labelX < rect.width / 2 ? -14 : 14)))
      y = Math.max(label.labelScreenY - MAX_LABEL_SHIFT_Y, Math.min(label.labelScreenY + MAX_LABEL_SHIFT_Y, y + (y < rect.height / 2 ? -22 : 12)))
    }
    placed.push({
      id: label.id,
      label: label.label,
      targetId: label.targetId,
      status: label.status,
      glyph: label.glyph,
      screenX: Math.max(48, Math.min(rect.width - 48, labelX)),
      screenY: y,
    })
  }
  labels.value = placed
}

let camera: PerspectiveCamera | null = null

function pickAt(event: PointerEvent): void {
  if (!world || !canvasRef.value || !camera) return
  const rect = canvasRef.value.getBoundingClientRect()
  const ndc = new Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  )
  const raycaster = new Raycaster()
  raycaster.setFromCamera(ndc, camera)
  const hit = raycaster.intersectObjects(world.pickTargets, false)[0]
  const data = hit?.object.userData
  if (!data) return
  if (data.subject) emit('select-subject', String(data.subject))
  else if (data.islandId) emit('select-island', String(data.islandId))
  else if (data.stageId) emit('select-stage', String(data.stageId))
}

function onPointerDown(event: PointerEvent): void {
  pointerStart = { x: event.clientX, y: event.clientY }
}

function onPointerUp(event: PointerEvent): void {
  if (!pointerStart) return
  const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y)
  pointerStart = null
  if (moved < DRAG_THRESHOLD) pickAt(event)
}

function onAction(): void {
  if (props.currentTopicId) emit('start-topic', props.currentTopicId)
}

function onOverlaySelect(id: string): void {
  const node = labels.value.find((label) => label.id === id)
  const target = node?.targetId ?? node?.label ?? id
  if (props.level === 'universe') emit('select-subject', target)
  else if (props.level === 'planet') emit('select-island', target)
  else emit('select-stage', target)
}


async function flyTo(target: Vector3 = new Vector3(0, 0, 0), radius = 18): Promise<void> {
  if (!cameraController) return
  const token = ++navigationGeneration
  const duration = reducedMotion.value ? 0 : 700
  const phi = FRAMING_PROFILES[props.level].phi
  const position = target.clone().add(new Vector3(
    0,
    radius * Math.cos(phi),
    radius * Math.sin(phi),
  ))
  await cameraController.animateTo(target, position, duration)
  if (token === navigationGeneration) refreshLabels()
}

let overviewTarget = new Vector3(0, 0, 0)
let overviewRadius = 18

const FRAMING_PROFILES: Record<UniverseSceneLevel, {
  radiusScale: number
  minRadius: number
  targetY: number
  phi: number
}> = {
  universe: { radiusScale: 1.0, minRadius: 7.0, targetY: 0, phi: Math.PI / 2.05 },
  planet: { radiusScale: 1.25, minRadius: 5.2, targetY: 0, phi: Math.PI / 4.4 },
  island: { radiusScale: 0.88, minRadius: 2.9, targetY: -0.35, phi: Math.PI / 3.6 },
}

function resetCamera(): void {
  void flyTo(overviewTarget, overviewRadius)
}

function restore(state?: { target: Vector3; radius: number }): void {
  void flyTo(state?.target ?? overviewTarget, state?.radius ?? overviewRadius)
}

function rebuildWorld(renderScene: Scene, activeCamera: PerspectiveCamera, container: HTMLElement): void {
  if (world) {
    renderScene.remove(world.root)
    disposeScene(world)
    world = null
  }
  world = buildUniverseScene(props.level, props.model, props.focusId, assets ?? undefined)
  sceneLevel.value = props.level
  renderScene.add(world.root)
  renderScene.updateMatrixWorld(true)
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const byType = new Map<string, number>()
    let meshes = 0
    world.root.traverse((obj) => {
      const mesh = obj as Mesh
      if (!mesh.isMesh && !(obj as unknown as LineSegments).isLineSegments) return
      meshes += 1
      const type = String(obj.userData.type || obj.type || 'unknown')
      byType.set(type, (byType.get(type) ?? 0) + 1)
    })
    const artTypes = new Map<string, number>()
    world.root.traverse((obj) => {
      const type = String(obj.userData.type ?? '')
      if (obj.userData.sharedArt && type) artTypes.set(type, (artTypes.get(type) ?? 0) + 1)
    })
    ;(window as unknown as { __universeDrawSources?: unknown }).__universeDrawSources = {
      level: props.level,
      meshes,
      byType: [...byType.entries()].sort((a, b) => b[1] - a[1]),
      artTypes: [...artTypes.entries()].sort((a, b) => b[1] - a[1]),
    }
  }
  const bounds = world.getBounds()
  const center = bounds.getCenter(new Vector3())
  const extent = bounds.getSize(new Vector3())
  const size = Math.max(5, extent.length())
  const vFov = (activeCamera.fov * Math.PI) / 180
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * activeCamera.aspect)
  const profile = FRAMING_PROFILES[props.level]
  overviewTarget = props.level === 'island'
    ? new Vector3(0, 0, 0)
    : center.clone().add(new Vector3(0, profile.targetY, 0))
  const horizontalFit = extent.x / (2 * Math.tan(hFov / 2)) * 1.15
  const verticalFit = (props.level === 'universe' ? extent.y : extent.z) / (2 * Math.tan(vFov / 2)) * 1.15
  const fitRadius = Math.max(horizontalFit, verticalFit) * profile.radiusScale
  overviewRadius = Math.max(profile.minRadius, fitRadius)
  if (!cameraController) {
    cameraController = new CameraController(activeCamera, {
      radius: overviewRadius, theta: 0, phi: profile.phi, target: overviewTarget.clone(),
    }, { pinchZoom: true, wheelZoom: true })
    cameraController.enable(container)
  }
  void flyTo(overviewTarget, overviewRadius)
  activeCamera.updateMatrixWorld(true)
  refreshLabels()
}

async function mountScene(): Promise<void> {
  const container = containerRef.value
  const canvas = canvasRef.value
  if (!container || !canvas || mounted) return
  const currentGeneration = ++generation
  const { WebGPURenderer } = await import('three/webgpu')
  try {
    const instance = new WebGPURenderer({ canvas, antialias: true, alpha: true })
    await instance.init()
    if (currentGeneration !== generation) {
      await instance.dispose()
      return
    }
    renderer = instance
    renderBackend.value = (instance.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
      ? 'webgpu'
      : 'webgl2'
  } catch {
    renderBackend.value = 'unavailable'
    emitRendererState()
    return
  }
  emitRendererState()
  const portraitFov = container.clientWidth / container.clientHeight < 0.75 ? 62 : 52
  camera = new PerspectiveCamera(portraitFov, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 300)
  assets = await loadUniverseAssets()
  if (currentGeneration !== generation) {
    assets.dispose()
    assets = null
    return
  }
  const renderScene = new Scene()
  renderSceneRef = renderScene
  if (props.level === 'island') {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = 1
  }
  renderScene.add(new HemisphereLight('#e7efff', '#4b4a70', 1.6))
  renderScene.add(new AmbientLight('#fff1d6', 0.32))
  const key = new DirectionalLight('#ffd8a0', 4.4)
  key.position.set(-10, 16, 10)
  renderScene.add(key)
  const fill = new DirectionalLight('#9ec8ff', 1.8)
  fill.position.set(12, 9, -12)
  renderScene.add(fill)
  rebuildWorld(renderScene, camera, container)
  const frameCamera = camera
  lifecycle.mount(canvas, container, {
    THREE: await import('three'),
    scene: renderScene,
    camera,
    renderer: renderer as unknown as SceneRenderer,
    getPixelRatio,
    render: () => {
      renderer?.render(renderScene, frameCamera)
      recordFrameTime(performance.now())
      publishMetrics()
    },
    onFrame: () => maybeRefreshLabels(),
    onContextLost: () => {
      renderBackend.value = 'unavailable'
      emitRendererState()
    },
  })
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointerup', onPointerUp)
  mounted = true
  mountCount += 1
  publishMetrics()
  setTimeout(() => refreshLabels(), 0)
}

function dispose(): void {
  generation += 1
  navigationGeneration += 1
  const canvas = canvasRef.value
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointerup', onPointerUp)
  }
  lifecycle.destroy()
  cameraController?.dispose(containerRef.value ?? undefined)
  cameraController = null
  if (world) disposeScene(world)
  world = null
  renderSceneRef = null
  assets?.dispose()
  assets = null
  sceneLevel.value = 'none'
  if (renderer) void renderer.dispose()
  renderer = null
  mounted = false
  disposeCount += 1
  ;(window as unknown as { __universeMetrics?: UniverseMetrics }).__universeMetrics = {
    backend: 'unavailable',
    frameTimes: frameTimes.slice(-120),
    stableFrameTimes: [...stableFrameTimes],
    drawCalls: 0,
    triangles: 0,
    memory: { geometries: 0, textures: 0, total: 0 },
    mountCount,
    disposeCount,
  }
}


watch(() => [props.level, props.focusId] as const, async () => {
  if (!mounted || !world || !renderSceneRef || !camera) return
  await nextTick()
  const container = containerRef.value
  if (container) rebuildWorld(renderSceneRef, camera, container)
})
onMounted(() => {
  void mountScene()
  document.addEventListener('visibilitychange', onVisibility)
})

onActivated(() => {
  if (mounted) lifecycle.resume()
})

onDeactivated(() => {
  if (mounted) lifecycle.pause()
})

function onVisibility(): void {
  lifecycle.setDocumentVisibilityPaused(document.hidden)
}

onBeforeUnmount(dispose)

interface RestoreState { target: Vector3; radius: number }
defineExpose({
  focus: flyTo,
  reset: resetCamera,
  restore: (state?: RestoreState) => restore(state),
  dispose: () => dispose(),
})
</script>

<style scoped>
.universe-scene {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background:
    radial-gradient(ellipse 42% 10% at 14% 82%, rgb(226 218 246 / 30%) 0%, transparent 70%),
    radial-gradient(ellipse 36% 8% at 86% 68%, rgb(238 226 250 / 24%) 0%, transparent 70%),
    radial-gradient(circle at 18% 16%, rgb(141 117 190 / 22%) 0%, transparent 26%),
    radial-gradient(circle at 78% 28%, #6a5aa8 0%, transparent 30%),
    radial-gradient(ellipse at 50% 88%, rgb(132 118 186 / 30%) 0%, transparent 48%),
    linear-gradient(180deg, #20294d 0%, #514d80 100%);
  touch-action: none;
}
.universe-scene__canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
