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
import { AmbientLight, DirectionalLight, HemisphereLight, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, type Object3D } from 'three'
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

function refreshLabels(): void {
  recordFrameTime(performance.now())
  publishMetrics()
  if (!world || !camera || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const candidates = world.pickTargets.map((target, index) => {
    const anchor = target.getWorldPosition(new Vector3())
    const projected = anchor.clone().project(camera as PerspectiveCamera)
    const top = anchor.clone()
    top.y += props.level === 'universe' ? 2.1 : 1.5
    const topProjected = top.project(camera as PerspectiveCamera)
    return {
      id: `n-${index}`,
      targetId: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? ''),
      subject: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? ''),
      label: labelFor(target),
      status: labelState(target),
      glyph: String(target.userData.glyph ?? '•'),
      screenX: (projected.x * 0.5 + 0.5) * rect.width,
      screenY: (-projected.y * 0.5 + 0.5) * rect.height,
      labelScreenX: (topProjected.x * 0.5 + 0.5) * rect.width,
      labelScreenY: (-topProjected.y * 0.5 + 0.5) * rect.height,
    }
  }).map((label) => ({
    ...label,
    labelScreenX: Math.max(4, Math.min(rect.width - 4, label.labelScreenX)),
    labelScreenY: Math.max(40, Math.min(rect.height - 40, label.labelScreenY)),
  }))
    .filter((label) => Number.isFinite(label.labelScreenX) && Number.isFinite(label.labelScreenY))
    .sort((a, b) => b.screenY - a.screenY)
    .slice(0, props.level === 'universe' ? 8 : 12)
  const placed: UniverseNodeLabel[] = []
  for (const label of candidates) {
    let y = label.labelScreenY
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const collides = placed.some((other) => Math.hypot(other.screenX - label.labelScreenX, other.screenY - y) < 44)
      if (!collides) break
      y = y < rect.height / 2 ? Math.max(40, y - 12) : Math.min(rect.height - 40, y + 12)
    }
    placed.push({
      id: label.id,
      label: label.label,
      targetId: label.targetId,
      status: label.status,
      glyph: label.glyph,
      screenX: label.labelScreenX,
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
  const position = target.clone().add(new Vector3(0, radius * 0.45, radius))
  await cameraController.animateTo(target, position, duration)
  if (token === navigationGeneration) refreshLabels()
}

let overviewTarget = new Vector3(0, 0, 0)
let overviewRadius = 18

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
  const bounds = world.getBounds()
  const center = bounds.getCenter(new Vector3())
  const extent = bounds.getSize(new Vector3())
  const size = Math.max(5, extent.length())
  const vFov = (activeCamera.fov * Math.PI) / 180
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * activeCamera.aspect)
  const limitingFov = Math.min(vFov, hFov)
  overviewTarget = center
  const fitRadius = Math.max(extent.x, extent.z) / (2 * Math.tan(limitingFov / 2)) * 1.08
  const horizontalFit = extent.x / (2 * Math.tan(hFov / 2)) * 1.15
  overviewRadius = props.level === 'universe'
    ? Math.max(15, fitRadius)
    : props.level === 'planet' ? Math.max(12, horizontalFit) : 4.2
  if (!cameraController) {
    cameraController = new CameraController(activeCamera, {
      radius: overviewRadius, theta: 0, phi: props.level === 'universe' ? Math.PI / 6.5 : Math.PI / 2.6, target: center,
    }, { pinchZoom: true, wheelZoom: true })
    cameraController.enable(container)
  }
  void flyTo(center, overviewRadius)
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
  camera = new PerspectiveCamera(52, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 300)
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
  renderScene.add(new HemisphereLight('#e7efff', '#4b4a70', 1.35))
  renderScene.add(new AmbientLight('#fff1d6', 0.32))
  const key = new DirectionalLight('#ffd8a0', 3.4)
  key.position.set(-10, 16, 10)
  renderScene.add(key)
  const fill = new DirectionalLight('#9ec8ff', 1.25)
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
  background: linear-gradient(180deg, #20294d 0%, #514d80 100%);
  touch-action: none;
}
.universe-scene__canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
