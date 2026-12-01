<template>
  <div ref="containerRef" class="castle-panorama">
    <canvas
      ref="canvasRef"
      class="castle-panorama__canvas"
      :aria-label="t('learning.castle.a11yLabel')"
    />
    <CastleTowerOverlay
      :labels="towerLabels"
      @select="emit('towerSelect', $event)"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'CastlePanorama' })

import {
  ref,
  computed,
  onMounted,
  onBeforeUnmount,
  onActivated,
  onDeactivated,
} from 'vue'
import { useI18n } from 'vue-i18n'
import type { Mesh } from 'three'
import CastleTowerOverlay, { type CastleTowerLabel } from './CastleTowerOverlay.vue'
import {
  projectCastleTowerLabels,
  towerTopAnchor,
} from './towerLabelProjection'
import type { CastleIndex, CastleTower, CastleWindow } from '@/api/learning'
import { getContinentTheme } from '@/data/continentThemes'
import { useSceneLifecycle } from '../scene3d/useSceneLifecycle'
import { useReducedMotion } from '@/composables/useReducedMotion'
import { CameraController, frameCastle } from './CameraController'
import {
  buildCastleScene,
  disposeScene,
  getTowerCenter,
  getCastleBounds,
  type CastleScene,
} from './CastleSceneBuilder'

const props = defineProps<{
  castle: CastleIndex
  /** Topic id from `?new=` — its brick drops in when the new floor renders. */
  newTopicId?: string | null
  newSubject?: string | null
  newDomain?: string | null
}>()

const emit = defineEmits<{
  towerSelect: [subject: string]
  windowSelect: [window: CastleWindow]
}>()

const { t } = useI18n()
const reducedMotion = useReducedMotion()

const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

let scene: CastleScene | null = null
let cameraController: CameraController | null = null
const handle = useSceneLifecycle()
let lifecycleMounted = false
let contextLost = false
let renderer: unknown = null
let camera: unknown = null
let raycaster: unknown = null
let pointerNdc: { x: number; y: number } | null = null
let dropAbort: AbortController | null = null

/** Tower labels projected to screen — computed during render. */
const towerLabels = ref<CastleTowerLabel[]>([])

/**
 * Local mirror for label feedback only. The page owns canonical selection
 * (layer + selectedSubject); focusTower/resetCamera and tap picks keep this
 * mirror aligned so the selected pill wins collision ranking.
 */
const selectedTower = ref<string | null>(null)

/** Subject display names for labels. */
const subjectLabel = computed(() => {
  const map: Record<string, string> = {}
  props.castle.towers.forEach((tw: CastleTower) => {
    map[tw.subject] = t(`learning.subject.${tw.subject}`, tw.subject)
  })
  return map
})

async function mount(): Promise<void> {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return

  const THREE = await import('three')
  const { initRapier } = await import('@/physics/rapierWorld')
  await initRapier()

  const width = container.clientWidth
  const height = container.clientHeight

  // Scene
  const newScene = new THREE.Scene()
  newScene.background = new THREE.Color('#c9ebf6')

  // Camera
  const newCamera = new THREE.PerspectiveCamera(55, width / height, 0.1, 200)
  camera = newCamera

  // Renderer
  const newRenderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  })
  newRenderer.shadowMap.enabled = true
  newRenderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer = newRenderer

  // Lights
  newScene.add(new THREE.AmbientLight(0xffffff, 0.82))
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.15)
  dirLight.position.set(-6, 14, 10)
  dirLight.castShadow = true
  dirLight.shadow.camera.left = -20
  dirLight.shadow.camera.right = 20
  dirLight.shadow.camera.top = 20
  dirLight.shadow.camera.bottom = -20
  newScene.add(dirLight)

  // Build castle
  scene = buildCastleScene(props.castle)
  newScene.add(scene.root)

  // Drop the newly mastered brick (F1). One brick only — the one on the
  // floor that owns `?new=`. Physics runs; the visual bounce respects
  // reduced-motion.
  if (props.newTopicId && props.newSubject) {
    void dropNewBrick()
  }

  // Camera controller — framed to the castle's real bounds so tall towers
  // are not clipped and a small castle is not a speck.
  const bounds = getCastleBounds(scene)
  cameraController = frameCastle(newCamera, bounds)
  cameraController.enable(canvas)

  // Raycaster for picking
  raycaster = new THREE.Raycaster()

  // Pointer tracking for tap-to-select
  canvas.addEventListener('pointerup', onPointerUp)

  // The shared handle owns the single rAF loop, resize observer, and
  // webglcontextlost listener.
  handle.mount(canvas, container, {
    THREE,
    scene: newScene,
    camera: newCamera,
    renderer: newRenderer,
    onFrame,
    onContextLost,
  })
  lifecycleMounted = true
}

function onFrame(): void {
  // Handle pending tap
  if (pointerNdc && scene && camera && raycaster) {
    handlePick()
    pointerNdc = null
  }

  // Update tower label positions; rendering is done by the lifecycle handle
  // after the shared clock has ticked.
  updateOverlayLabels()
}

function onPointerUp(e: PointerEvent): void {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  pointerNdc = {
    x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
  }
}

function onContextLost(e: Event): void {
  e.preventDefault()
  contextLost = true
  console.error('[CastlePanorama] WebGL context lost')
}

/**
 * Animate the single new brick for `?new=` — the last brick on the floor
 * that owns the new topic. Everything else stays static (F1/R6: only one
 * brick ever animates).
 */
async function dropNewBrick(): Promise<void> {
  if (!scene || !camera) return

  const subject = props.newSubject
  const anchor = props.newDomain ?? ''
  const tower = props.castle.towers.find((tw) => tw.subject === subject)
  if (!subject || !tower) return

  const floorIndex = tower.floors.findIndex((f) => (f.domain || '') === anchor)
  if (floorIndex < 0) return

  const group = scene.towers.get(subject)
  if (!group) return

  // The floor group sits at y = floorIndex * FLOOR_HEIGHT + FLOOR_HEIGHT/2
  const floorGroup = group.children.find(
    (child) =>
      (child.userData as { floorIndex?: number }).floorIndex === floorIndex,
  )
  if (!floorGroup) return

  const bricks = floorGroup.children.filter(
    (child) => (child.userData as { type?: string }).type === 'brick',
  )
  if (bricks.length === 0) return

  const brick = bricks[bricks.length - 1] as Mesh
  const { getWorld } = await import('@/physics/rapierWorld')
  const { animateBrickDrop } = await import('./BrickDropAnimation')
  const world = getWorld()

  // World position: floor group is a child of the tower group
  const targetWorld = brick.position.clone()
  floorGroup.localToWorld(targetWorld)

  // Detach from the floor group so physics can drive it in world space
  floorGroup.remove(brick)
  if (scene) scene.root.add(brick)
  brick.position.copy(targetWorld)
  brick.position.y += 0.4

  dropAbort?.abort()
  dropAbort = new AbortController()

  try {
    await animateBrickDrop(brick, targetWorld, world, {
      reducedMotion: reducedMotion.value,
      signal: dropAbort.signal,
    })
  } catch {
    // Drop aborted or world freed on teardown — the brick keeps its target transform
  }
}

function handlePick(): void {
  if (!pointerNdc || !camera || !raycaster || !scene) return

  const THREE_raycaster = raycaster as {
    setFromCamera: (coords: { x: number; y: number }, cam: unknown) => void
    intersectObjects: (
      objs: unknown[],
      recursive: boolean,
    ) => Array<{ object: unknown }>
  }
  THREE_raycaster.setFromCamera(pointerNdc, camera)

  // Windows first (higher priority — smaller targets)
  const windowHits = THREE_raycaster.intersectObjects(scene.windows, false)
  if (windowHits.length > 0) {
    const hit = windowHits[0].object as { userData: { window?: CastleWindow } }
    if (hit.userData.window) {
      emit('windowSelect', hit.userData.window)
      return
    }
  }

  // Then towers
  const towerMeshes: unknown[] = []
  scene.towers.forEach((group) => {
    group.traverse((obj) => {
      if ((obj as { type?: string }).type === 'Mesh') towerMeshes.push(obj)
    })
  })
  const towerHits = THREE_raycaster.intersectObjects(towerMeshes, false)
  if (towerHits.length > 0) {
    const hit = towerHits[0].object as { userData: { subject?: string } }
    if (hit.userData.subject) {
      selectedTower.value = hit.userData.subject
      emit('towerSelect', hit.userData.subject)
    }
  }
}

function updateOverlayLabels(): void {
  if (!scene || !camera || !containerRef.value) return
  const container = containerRef.value
  const width = container.clientWidth
  const height = container.clientHeight
  if (width <= 0 || height <= 0) return

  const cam = camera as Parameters<typeof projectCastleTowerLabels>[1]
  cam.updateMatrixWorld()

  const anchors = Array.from(scene.towers, ([subject, group]) =>
    towerTopAnchor(group, subject),
  )

  towerLabels.value = projectCastleTowerLabels(
    anchors,
    cam,
    { width, height },
    selectedTower.value,
  ).map((label) => {
    const tower = props.castle.towers.find((tw) => tw.subject === label.id)
    return {
      id: label.id,
      screenX: label.screenX,
      screenY: label.screenY,
      name: subjectLabel.value[label.id] ?? label.id,
      icon: getContinentTheme(label.id).icon,
      mastered: tower?.mastered_count ?? 0,
      total: tower?.total_count ?? 0,
      selected: label.id === selectedTower.value,
    }
  })
}

function onVisibilityChange(): void {
  if (!lifecycleMounted || contextLost) return
  handle.setDocumentVisibilityPaused(document.hidden)
}

function teardown(): void {
  handle.destroy()
  lifecycleMounted = false
  document.removeEventListener('visibilitychange', onVisibilityChange)

  // Stop any in-flight brick drop before the world is torn down
  dropAbort?.abort()
  dropAbort = null

  const canvas = canvasRef.value
  if (canvas) {
    canvas.removeEventListener('pointerup', onPointerUp)
  }

  if (cameraController) {
    cameraController.dispose(canvas ?? undefined)
    cameraController = null
  }

  if (scene) {
    disposeScene(scene)
    scene = null
  }

  if (renderer) {
    const r = renderer as { dispose: () => void; forceContextLoss: () => void }
    r.dispose()
    r.forceContextLoss()
    renderer = null
  }

  camera = null
}

onMounted(async () => {
  await mount()
  if (!lifecycleMounted) return
  // mount() clears the handle's pause flags — apply the initial visibility
  // only after mounting so a hidden background tab stays paused.
  if (document.hidden) handle.setDocumentVisibilityPaused(true)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onActivated(() => {
  if (lifecycleMounted && !contextLost) handle.resume()
})

onDeactivated(() => {
  if (lifecycleMounted) handle.pause()
})

onBeforeUnmount(() => {
  teardown()
})

defineExpose({
  /** Transition the camera to focus on a tower (called by parent after towerSelect). */
  focusTower: async (subject: string): Promise<void> => {
    if (!cameraController || !scene) return
    const group = scene.towers.get(subject)
    if (!group) return
    const center = getTowerCenter(group)
    const stage = (group.userData as { stage?: number }).stage ?? 0
    await cameraController.transitionToTower(center, [2, 3, 4, 6][stage])
    selectedTower.value = subject
  },
  /** Return to the full panorama view. */
  resetCamera: async (): Promise<void> => {
    if (!cameraController) return
    await cameraController.transitionToPanorama()
    selectedTower.value = null
  },
})
</script>

<style scoped>
.castle-panorama {
  position: relative;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.castle-panorama__canvas {
  display: block;
  width: 100%;
  height: 100%;
}

</style>
