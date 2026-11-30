<template>
  <div
    v-if="failed"
    class="knowledge-ocean-3d knowledge-ocean-3d--fallback"
    role="status"
  >
    <p class="knowledge-ocean-3d__message">
      {{ t('learning.ocean3d.fallback') }}
    </p>
  </div>
  <div v-else ref="containerRef" class="knowledge-ocean-3d">
    <canvas
      ref="canvasRef"
      class="knowledge-ocean-3d__canvas"
      :aria-label="t('learning.ocean.a11yLabel')"
      @dblclick="onDoubleClick"
      @pointerup="onPointerUp"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
    />
    <OceanNodeOverlay
      v-if="viewMode === 'ocean'"
      :labels="overlayLabels"
      @select="onOverlaySelect"
    />
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  onActivated,
  onDeactivated,
} from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  Object3D,
  PerspectiveCamera,
  Raycaster,
  Scene,
  WebGLRenderer,
} from 'three'
import { isWebGLAvailable } from '@/composables/useWebGLAvailable'
import { useReducedMotion } from '@/composables/useReducedMotion'
import { usePinchGesture } from '@/composables/usePinchGesture'
import { useSceneLifecycle } from '../scene3d/useSceneLifecycle'
import type {
  OceanDomain,
  OceanSubject,
} from '@/components/learning/KnowledgeOcean.vue'
import { layoutOceanDomains, layoutOceanNodes } from './oceanGeometry'
import { buildOceanScene, type OceanScene } from './OceanSceneBuilder'
import { createOceanWater, type OceanWater } from './OceanWater'
import { projectSceneLabels, resolveSceneLabelVisibility } from '../scene3d/projectSceneLabels'
import OceanNodeOverlay from './OceanNodeOverlay.vue'
import type { OceanCameraController } from './OceanCameraController'
import {
  composeDomainId,
  parseDomainId,
  type OceanNodeRef,
  type OceanOverlayLabel,
  type OceanRenderNode,
} from './types'

defineOptions({ name: 'KnowledgeOcean3D' })

export type { OceanNodeRef } from './types'

const props = defineProps<{
  subjects: OceanSubject[]
  domains: OceanDomain[]
  selectedSubject: string
  selectedDomain: string
  selectedTopicLevel: boolean
}>()

const emit = defineEmits<{
  previewSubject: [subject: string]
  selectSubject: [subject: string]
  previewDomain: [payload: { subject: string; domain: string }]
  selectDomain: [payload: { subject: string; domain: string }]
  zoomOut: []
  fallback: []
  interacted: []
  oceanNavigation: [OceanNodeRef | null]
}>()

const { t } = useI18n()
const reducedMotion = useReducedMotion()

const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const failed = ref(false)
const overlayLabels = ref<OceanOverlayLabel[]>([])

const handle = useSceneLifecycle()
let lifecycleMounted = false
let contextLost = false
let disposed = false
let THREE: typeof import('three') | null = null
let ndc: import('three').Vector2 | null = null
let scene: Scene | null = null
let camera: PerspectiveCamera | null = null
let raycaster: Raycaster | null = null
let renderer: WebGLRenderer | null = null
let water: OceanWater | null = null
let oceanScene: OceanScene | null = null
let cameraController: OceanCameraController | null = null

/** Which level's tiles are on the canvas. Derived from page selection. */
const sceneLevel = computed<'subject' | 'domain'>(() =>
  props.selectedSubject ? 'domain' : 'subject',
)
/** Topic view is a 2D overlay owned by the page; the ocean pauses while shown. */
const viewMode = computed<'ocean' | 'topic'>(() =>
  props.selectedTopicLevel ? 'topic' : 'ocean',
)

const subjectNodes = computed(() => layoutOceanNodes(props.subjects))
const domainNodes = computed(() => layoutOceanDomains(props.domains))
const activeNodes = computed(() =>
  sceneLevel.value === 'domain' ? domainNodes.value : subjectNodes.value,
)
const renderNodes = computed<OceanRenderNode[]>(() => {
  const subjectCounts = new Map(props.subjects.map((s) => [s.id, s.topicCount]))
  const domainCounts = new Map(props.domains.map((d) => [d.id, d.topicCount]))
  return activeNodes.value.map((node) => {
    const topicCount =
      sceneLevel.value === 'domain'
        ? (domainCounts.get(node.id) ?? 0)
        : (subjectCounts.get(node.id) ?? 0)
    return {
      id: node.id,
      x: node.x,
      z: node.z,
      worldRadius: node.worldRadius,
      displayName: node.displayName,
      icon: 'icon' in node ? node.icon : '🧭',
      topicCount,
      masteredCount: Math.round(node.masteryRatio * topicCount),
    }
  })
})

/** Pending pointer picks are consumed by onFrame (never picked synchronously). */
let pendingPick: { x: number; y: number; kind: 'preview' | 'select' } | null =
  null

/** Find the group carrying island/domain metadata from any child mesh. */
function pickMetadata(object: Object3D | null): Record<string, unknown> | null {
  let current: Object3D | null = object
  while (current) {
    const data = current.userData as Record<string, unknown>
    if (data.islandId || data.domainId || data.subject) return data
    current = current.parent
  }
  return null
}

function toNodeRef(data: Record<string, unknown>): OceanNodeRef | null {
  const id =
    typeof data.islandId === 'string'
      ? data.islandId
      : typeof data.domainId === 'string'
        ? composeDomainId(
            typeof data.subject === 'string' ? data.subject : props.selectedSubject,
            parseDomainId(data.domainId, props.selectedSubject),
          )
        : ''
  const node = activeNodes.value.find((candidate) => candidate.id === id)
  if (!node) return null
  return {
    id: node.id,
    ...(sceneLevel.value === 'domain' && typeof data.subject === 'string'
      ? { subject: data.subject }
      : {}),
    x: node.x,
    z: node.z,
    worldRadius: node.worldRadius,
  }
}

function pickAt(x: number, y: number): Record<string, unknown> | null {
  const canvas = canvasRef.value
  if (!THREE || !raycaster || !canvas || !oceanScene || !camera) return null
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null

  if (!ndc) return null
  ndc.set(
    ((x - rect.left) / rect.width) * 2 - 1,
    -((y - rect.top) / rect.height) * 2 + 1,
  )
  raycaster.setFromCamera(ndc, camera)
  // pickTargets are Groups: descendants are meshes and carry the same
  // userData, but raycasting must be recursive to reach them.
  const hits = raycaster.intersectObjects(oceanScene.pickTargets, true)
  for (const hit of hits) {
    const data = pickMetadata(hit.object)
    if (data) return data
  }
  return null
}

function dispatchPick(
  data: Record<string, unknown>,
  kind: 'preview' | 'select',
): void {
  const isDomain = sceneLevel.value === 'domain'
  const id = isDomain ? data.domainId : data.islandId
  if (typeof id !== 'string') return
  const subject =
    typeof data.subject === 'string' ? data.subject : props.selectedSubject
  const payload = { subject, domain: id }

  if (isDomain) {
    if (kind === 'preview') emit('previewDomain', payload)
    else emit('selectDomain', payload)
  } else {
    if (kind === 'preview') emit('previewSubject', id)
    else emit('selectSubject', id)
  }

  const node = toNodeRef(data)
  if (node) emit('oceanNavigation', node)
}

function onDoubleClick(event: MouseEvent): void {
  emit('interacted')
  if (viewMode.value === 'topic' || contextLost || !lifecycleMounted) return
  pendingPick = { x: event.clientX, y: event.clientY, kind: 'select' }
}

function onPointerUp(event: PointerEvent): void {
  emit('interacted')
  if (viewMode.value === 'topic' || contextLost || !lifecycleMounted) return
  if (pinch.isPinching.value) return
  pendingPick = { x: event.clientX, y: event.clientY, kind: 'preview' }
}

const pinch = usePinchGesture({
  onPinchOut: () => {
    if (viewMode.value === 'topic' || contextLost) return
    emit('zoomOut')
    emit('oceanNavigation', null)
    void cameraController?.ascend()
  },
  onPinchIn: (touch) => {
    if (viewMode.value === 'topic' || contextLost) return
    const data = pickAt(touch.clientX, touch.clientY)
    if (data && typeof data.islandId === 'string') {
      const node = toNodeRef(data)
      if (node) {
        emit('selectSubject', node.id)
        emit('oceanNavigation', node)
        void cameraController?.diveTo(node)
      }
    }
  },
})

function onTouchStart(event: TouchEvent): void {
  emit('interacted')
  if (viewMode.value === 'topic' || contextLost) return
  pinch.onTouchStart(event)
}

function onTouchMove(event: TouchEvent): void {
  if (viewMode.value === 'topic' || contextLost) return
  pinch.onTouchMove(event)
}

function onTouchEnd(): void {
  pinch.onTouchEnd()
}

function onFrame(now: number): void {
  if (!water || !camera || viewMode.value === 'topic') return
  water.update(now / 1000)
  updateOverlayLabels()

  const pending = pendingPick
  pendingPick = null
  if (!pending) return
  const data = pickAt(pending.x, pending.y)
  if (!data) return
  dispatchPick(data, pending.kind)
  if (pending.kind === 'select') {
    const node = toNodeRef(data)
    if (node) void cameraController?.diveTo(node)
  }
}

function onContextLost(event: Event): void {
  event.preventDefault()
  contextLost = true
  markFailed()
}

function onVisibilityChange(): void {
  if (!lifecycleMounted || contextLost) return
  handle.setDocumentVisibilityPaused(document.hidden)
}

/** Project the active tiles into bounded HTML labels when the camera moves. */
function updateOverlayLabels(): void {
  const container = containerRef.value
  if (!camera || !container) return
  const nodes = renderNodes.value
  const selectedId = sceneLevel.value === 'domain'
    ? composeDomainId(props.selectedSubject, props.selectedDomain)
    : props.selectedSubject
  const projected = projectSceneLabels(
    nodes.map((node) => ({
      id: node.id,
      worldPosition: new THREE!.Vector3(
        node.x,
        node.worldRadius * 2 + 1.2,
        node.z,
      ),
      width: 120,
      height: 44,
      priority: node.id === selectedId ? 0 : 1,
      data: node,
    })),
    camera,
    { width: container.clientWidth, height: container.clientHeight },
  )

  // Non-selected pills are ranked by camera distance; selected always wins.
  for (const label of projected) {
    if (label.data?.id === selectedId) continue
    const node = label.data!
    label.priority = 1 + camera.position.distanceToSquared(
      new THREE!.Vector3(node.x, node.worldRadius * 2 + 1.2, node.z),
    )
  }

  const visibleIds = resolveSceneLabelVisibility(
    projected,
    { width: container.clientWidth, height: container.clientHeight },
    container.clientWidth < 640 ? 6 : 10,
  )
  overlayLabels.value = projected
    .filter((label) => visibleIds.has(label.id))
    .map((label) => ({
      id: label.id,
      screenX: label.x,
      screenY: label.y,
      displayName: label.data!.displayName,
      icon: label.data!.icon,
      masteredCount: label.data!.masteredCount,
      topicCount: label.data!.topicCount,
      selected: label.id === selectedId,
    }))
}

/** Route an overlay pill activation through the existing pick dispatch. */
function onOverlaySelect(id: string): void {
  if (viewMode.value === 'topic' || contextLost || !lifecycleMounted) return
  dispatchPick(
    sceneLevel.value === 'domain'
      ? {
          domainId: parseDomainId(id, props.selectedSubject),
          subject: props.selectedSubject,
        }
      : { islandId: id },
    'select',
  )
}

/** Add or remove the ocean group for the current view mode. */
function syncOceanVisibility(): void {
  if (!scene || !oceanScene) return
  if (viewMode.value === 'topic') {
    if (oceanScene.root.parent === scene) scene.remove(oceanScene.root)
    overlayLabels.value = []
    return
  }
  if (oceanScene.root.parent !== scene) scene.add(oceanScene.root)
}

/** Rebuild the ocean tiles only when the level or source data changes. */
function rebuildOceanScene(): void {
  if (!scene || !THREE) return
  if (scene && oceanScene) {
    if (oceanScene.root.parent === scene) scene.remove(oceanScene.root)
    oceanScene.dispose()
    oceanScene = null
  }
  overlayLabels.value = []

  const nodes = activeNodes.value
  oceanScene = buildOceanScene(nodes, {
    domainMode: sceneLevel.value === 'domain',
    reducedMotion: reducedMotion.value,
  })
  // Topic mode only hides the ocean group; the overlay is re-projected on resume.
  syncOceanVisibility()
}

function markFailed(): void {
  if (failed.value) return
  failed.value = true
  emit('fallback')
}

async function mountScene(): Promise<void> {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container || disposed) return
  if (!isWebGLAvailable()) {
    markFailed()
    return
  }

  try {
    // Heavy three.js module is loaded only after WebGL detection succeeds.
    const loaded = await import('three')
    if (disposed) return
    THREE = loaded

    const width = Math.max(container.clientWidth, 1)
    const height = Math.max(container.clientHeight, 1)
    const newScene = new loaded.Scene()
    newScene.background = null
    const newCamera = new loaded.PerspectiveCamera(55, width / height, 0.1, 200)
    const newRenderer = new loaded.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
    })
    newRenderer.shadowMap.enabled = false

    newScene.add(new loaded.AmbientLight(0xffffff, 0.75))
    const sunlight = new loaded.DirectionalLight(0xffffff, 0.7)
    sunlight.position.set(5, 10, 8)
    newScene.add(sunlight)

    scene = newScene
    camera = newCamera
    renderer = newRenderer
    raycaster = new loaded.Raycaster()
    ndc = new loaded.Vector2()

    water = createOceanWater(loaded, { reducedMotion: reducedMotion.value })
    newScene.add(water.mesh)
    rebuildOceanScene()

    const { createOceanCameraController } =
      await import('./OceanCameraController')
    if (disposed) return
    cameraController = createOceanCameraController(newCamera, {
      instant: reducedMotion.value,
    })

    handle.mount(canvas, container, {
      THREE: loaded,
      scene: newScene,
      camera: newCamera,
      renderer: newRenderer,
      onFrame,
      onContextLost,
    })
    lifecycleMounted = true
    if (document.hidden && !contextLost)
      handle.setDocumentVisibilityPaused(true)
  } catch {
    markFailed()
  }
}

onMounted(() => {
  void mountScene()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

/** Rebuild tiles only when the level or data changes. */
watch([sceneLevel, () => props.subjects, () => props.domains], () => {
  if (!lifecycleMounted || contextLost) return
  rebuildOceanScene()
})

/** Topic mode toggles visibility of the existing ocean group — no rebuild. */
watch(viewMode, () => {
  if (!lifecycleMounted || contextLost) return
  syncOceanVisibility()
})

onActivated(() => {
  if (lifecycleMounted && !contextLost) handle.resume()
})

onDeactivated(() => {
  if (lifecycleMounted) handle.pause()
})

onBeforeUnmount(() => {
  disposed = true
  pinch.reset()
  handle.destroy()
  lifecycleMounted = false
  document.removeEventListener('visibilitychange', onVisibilityChange)

  cameraController?.dispose()
  cameraController = null

  overlayLabels.value = []

  if (scene && oceanScene) scene.remove(oceanScene.root)
  oceanScene?.dispose()
  oceanScene = null

  water?.dispose()
  water = null

  renderer?.dispose()
  renderer?.forceContextLoss()
  renderer = null
  scene = null
  camera = null
  raycaster = null
  ndc = null
  THREE = null
})

defineExpose({
  /** Return the camera to the L0 ocean overview. */
  resetCamera: async (): Promise<void> => {
    await cameraController?.reset()
  },
  /** Resolve a node id in the currently visible L0/L1 scene. */
  getNodeById: (id: string): OceanNodeRef | null => {
    const node = activeNodes.value.find((candidate) => candidate.id === id)
    if (!node) return null
    return {
      id: node.id,
      x: node.x,
      z: node.z,
      worldRadius: node.worldRadius,
    }
  },
  /** Return the centroid of the current active scene for level framing. */
  getActiveCluster: (): OceanNodeRef | null => {
    const nodes = activeNodes.value
    if (nodes.length === 0) return null
    const x = nodes.reduce((sum, node) => sum + node.x, 0) / nodes.length
    const z = nodes.reduce((sum, node) => sum + node.z, 0) / nodes.length
    const worldRadius = Math.max(
      ...nodes.map((node) => Math.hypot(node.x - x, node.z - z) + node.worldRadius),
    )
    return { id: props.selectedSubject || 'active-cluster', x, z, worldRadius }
  },
  /** Frame the active L0/L1 node. */
  diveTo: async (node: OceanNodeRef): Promise<void> => {
    await cameraController?.diveTo(node)
  },
})
</script>

<style scoped>
.knowledge-ocean-3d {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
}

.knowledge-ocean-3d__canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.knowledge-ocean-3d--fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  border-radius: 20px;
  background: var(--ocean-sea-color, #cfe8f5);
}

.knowledge-ocean-3d__message {
  max-width: 32rem;
  margin: 0;
  text-align: center;
  color: var(--ocean-label-color);
  font-size: 1rem;
  line-height: 1.6;
}
</style>
