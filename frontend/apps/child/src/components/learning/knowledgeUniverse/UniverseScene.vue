<template>
  <div
    ref="containerRef"
    class="universe-scene"
    :data-renderer="renderBackend"
    data-test="universe-scene"
  >
    <canvas ref="canvasRef" class="universe-scene__canvas" :aria-label="t('learning.universe.universeTitle')" />
    <UniverseNodeOverlay :nodes="labels" @select="onOverlaySelect" />
    <UniverseHud
      :title="title"
      :progress="progressText"
      :action-label="actionLabel"
      @back="emit('back')"
      @reset="resetCamera"
      @action="onAction"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'UniverseScene' })
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, type Object3D } from 'three'
import { CameraController } from '../scene3d/OrbitCameraController'
import type { SceneRenderer } from '../scene3d/useSceneLifecycle'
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
const lifecycle = useSceneLifecycle()
const labels = ref<UniverseNodeLabel[]>([])
const DRAG_THRESHOLD = 10

let world: ReturnType<typeof buildUniverseScene> | null = null
let renderer: WebGPURenderer | null = null
let cameraController: CameraController | null = null
let generation = 0
let navigationGeneration = 0
let pointerStart: { x: number; y: number } | null = null
let mounted = false

function emitRendererState(): void {
  emit('renderer-state', renderBackend.value)
}

function labelState(obj: Object3D): UniverseNodeLabel['status'] {
  const state = obj.userData.visualState
  return state === 'mastered' || state === 'learning' || state === 'review' || state === 'locked'
    ? state
    : 'available'
}

function refreshLabels(): void {
  if (!world || !camera || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  labels.value = world.pickTargets.slice(0, 12).map((target, index) => {
    const projected = target.position.clone().project(camera as PerspectiveCamera)
    return {
      id: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? index),
      label: String(target.userData.subject ?? target.userData.islandId ?? target.userData.stageId ?? ''),
      status: labelState(target),
      glyph: String(target.userData.glyph ?? '•'),
      screenX: (projected.x * 0.5 + 0.5) * rect.width,
      screenY: (-projected.y * 0.5 + 0.5) * rect.height,
    }
  })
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
  if (props.level === 'universe') emit('select-subject', id)
  else if (props.level === 'planet') emit('select-island', id)
  else emit('select-stage', id)
}

async function flyTo(target: Vector3, radius: number): Promise<void> {
  if (!cameraController) return
  const token = ++navigationGeneration
  const duration = reducedMotion.value ? 0 : 700
  const position = target.clone().add(new Vector3(0, radius * 0.45, radius))
  await cameraController.animateTo(target, position, duration)
  if (token === navigationGeneration) refreshLabels()
}

function resetCamera(): void {
  void flyTo(new Vector3(0, 0, 0), 18)
}

function restore(state?: { target: Vector3; radius: number }): void {
  void flyTo(state?.target ?? new Vector3(0, 0, 0), state?.radius ?? 18)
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
  const renderScene = new Scene()
  world = buildUniverseScene(props.level, props.model, props.focusId)
  renderScene.add(world.root)
  cameraController = new CameraController(camera, {
    radius: 18, theta: 0, phi: Math.PI / 3, target: new Vector3(0, 0, 0),
  }, { pinchZoom: true, wheelZoom: true })
  cameraController.enable(container)
  lifecycle.mount(canvas, container, {
    THREE: await import('three'),
    scene: renderScene,
    camera,
    renderer: renderer as unknown as SceneRenderer,
    onFrame: () => refreshLabels(),
    onContextLost: () => {
      renderBackend.value = 'unavailable'
      emitRendererState()
    },
  })
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointerup', onPointerUp)
  mounted = true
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
  if (renderer) void renderer.dispose()
  renderer = null
  mounted = false
}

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
