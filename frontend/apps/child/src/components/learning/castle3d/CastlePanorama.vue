<template>
  <div ref="containerRef" class="castle-panorama">
    <canvas
      ref="canvasRef"
      class="castle-panorama__canvas"
      :aria-label="t('learning.castle.a11yLabel')"
    />
    <CastleTowerOverlay
      :labels="[]"
      :zoom-level="zoomLevel"
      @select="emit('towerSelect', $event)"
    />
    <CastleToolbar
      :zoom="zoomLevel"
      :fullscreen-supported="fullscreenSupported"
      :is-fullscreen="isFullscreen"
      @zoom-in="onToolbarZoom(1.35)"
      @zoom-out="onToolbarZoom(1 / 1.35)"
      @panorama="onToolbarPanorama"
      @reset="onToolbarReset"
      @auto-fit="onToolbarAutoFit"
      @fullscreen="onToolbarFullscreen"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'CastlePanorama' })

import { ref, computed, onMounted, onBeforeUnmount, onActivated, onDeactivated } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  DataTexture,
  LinearFilter,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  Vector3,
  Mesh,
  type Group,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { CameraController, type OrbitState } from '../scene3d/OrbitCameraController'
import CastleTowerOverlay, { type CastleTowerLabel } from './CastleTowerOverlay.vue'
import CastleToolbar from './CastleToolbar.vue'
import { projectCastleTowerLabels, towerTopAnchor } from './towerLabelProjection'
import type { CastleIndex, CastleTower, CastleWindow } from '@/api/learning'
import { getContinentTheme } from '@/data/continentThemes'
import { FEATURED_LABEL_ORDER } from './towerLabelProjection'
import { useSceneLifecycle } from '../scene3d/useSceneLifecycle'
import { useReducedMotion } from '@/composables/useReducedMotion'
import { stepPhysics } from '@/physics/rapierWorld'
import {
  buildCastleScene,
  buildingStage,
  castleWindUniform,
  disposeScene,
  getSubjectBounds,
  type CastleScene,
} from './CastleSceneBuilder'

const props = defineProps<{
  castle: CastleIndex
  /** Topic id from `?new=` — its brick drops in when the new floor renders. */
  newTopicId?: string | null
  newSubject?: string | null
  newDomain?: string | null
  /** Dev-only growth preview stage (1–5); never set in production. */
  previewStage?: number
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
let renderScene: Scene | null = null
let cameraController: CameraController | null = null
const handle = useSceneLifecycle()
let lifecycleMounted = false
let contextLost = false
let mountGeneration = 0
let renderer: WebGLRenderer | null = null
let camera: unknown = null
let skyGroup: Object3D | null = null
let raycaster: unknown = null
let pointerNdc: { x: number; y: number } | null = null
let dropAbort: AbortController | null = null
let sceneTime = 0

/** Tower labels projected to screen — computed during render. */
type QualityTier = 'high' | 'balanced' | 'fast'
let qualityTier: QualityTier = 'high'
let frameCostEMA = 16
let slowFrameStreak = 0
let lastTierChange = 0
let composer: EffectComposer | null = null
let aoPass: GTAOPass | null = null
let bloomPass: UnrealBloomPass | null = null

type FinishKind = 'water' | 'foliage' | 'stone' | 'roof' | 'wood' | 'ground'
const finishNormalMaps = new Map<FinishKind, DataTexture>()
const finishVariation = new WeakSet<MeshStandardMaterial>()

interface FinishSpec {
  normalScale: number
  normalRepeat: [number, number]
  roughness: [number, number]
  patched: boolean
}

const FINISH_SPECS: Record<FinishKind, FinishSpec> = {
  water: { normalScale: 0.085, normalRepeat: [3, 2], roughness: [0.16, 0.32], patched: false },
  foliage: { normalScale: 0.07, normalRepeat: [2, 2], roughness: [0.7, 0.9], patched: true },
  stone: { normalScale: 0.24, normalRepeat: [4, 4], roughness: [0.62, 0.86], patched: true },
  roof: { normalScale: 0.2, normalRepeat: [4, 3], roughness: [0.54, 0.76], patched: true },
  wood: { normalScale: 0.13, normalRepeat: [1, 3], roughness: [0.7, 0.88], patched: true },
  ground: { normalScale: 0.11, normalRepeat: [2, 2], roughness: [0.8, 0.94], patched: true },
}

/** Tiny tileable normal maps add surface grain without new passes or downloads. */
function getFinishNormalMap(kind: FinishKind): DataTexture {
  const cached = finishNormalMaps.get(kind)
  if (cached) return cached

  const spec = FINISH_SPECS[kind]
  const size = 32
  const data = new Uint8Array(size * size * 4)
  const tau = Math.PI * 2
  // Integer wave counts keep both axes seamless under RepeatWrapping.
  const stoneLike = kind === 'stone' || kind === 'roof'
  const hill = (x: number, y: number) => (kind === 'water'
    ? Math.sin(tau * (2 * x + Math.sin(tau * y / 8) * 0.25) / size) * 0.55
      + Math.sin(tau * 4 * y / size) * 0.2
    : stoneLike
      ? Math.sin(tau * (4 * x + Math.sin(tau * y / 8) * 0.3) / size) * 0.4
        + Math.cos(tau * 8 * y / size) * 0.16
        + Math.sin(tau * (x + y) / size) * 0.1
      : kind === 'wood'
        ? Math.sin(tau * (x + Math.sin(tau * y / 16) * 0.15) / size) * 0.55
          + Math.cos(tau * 4 * y / size) * 0.1
        : Math.sin(tau * (2 * x + Math.sin(tau * 2 * y / size) * 0.35) / size) * 0.5
          + Math.cos(tau * 4 * y / size) * 0.18)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4
      const height = hill(x, y)
      const dx = hill((x + 1) % size, y) - height
      const dy = hill(x, (y + 1) % size) - height
      const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)))
      const strength = kind === 'roof' ? 82 : kind === 'wood' ? 60 : 70
      data[index] = clamp(128 - dx * strength)
      data[index + 1] = clamp(128 - dy * strength)
      data[index + 2] = 255
      data[index + 3] = 255
    }
  }
  const map = new DataTexture(data, size, size)
  map.magFilter = LinearFilter
  map.minFilter = LinearFilter
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  map.repeat.set(spec.normalRepeat[0], spec.normalRepeat[1])
  map.needsUpdate = true
  finishNormalMaps.set(kind, map)
  return map
}

/**
 * Object-space colour variation for procedural materials only. GLB materials
 * are already patched by CastleModelAssets and are never passed here.
 */
function applyFinishVariation(mat: MeshStandardMaterial, kind: FinishKind): void {
  if (!FINISH_SPECS[kind].patched || finishVariation.has(mat)) return
  finishVariation.add(mat)
  const variation = {
    foliage: 'shade *= 0.94 + 0.1 * grain + 0.04 * blotch;',
    stone: 'shade *= 0.88 + 0.17 * grain + 0.09 * block;',
    roof: 'shade *= 0.93 + 0.1 * grain + 0.06 * block;',
    wood: 'shade *= 0.95 + 0.08 * grain + 0.05 * streak;',
    ground: 'shade *= 0.95 + 0.08 * grain + 0.03 * blotch;',
    water: '',
  }[kind]
  if (!variation) return
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vCastleFinishPos;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vCastleFinishPos = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vCastleFinishPos;
         float castleFinishHash(vec3 p) {
           return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
         }
         void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float grain = castleFinishHash(floor(vCastleFinishPos * 6.0));
         float blotch = castleFinishHash(floor(vCastleFinishPos * 1.6));
         float block = castleFinishHash(floor(vCastleFinishPos * vec3(2.4, 3.2, 2.4)));
         float streak = sin(vCastleFinishPos.y * 19.0 + sin(vCastleFinishPos.x * 7.0) * 2.0) * 0.5 + 0.5;
         float shade = 1.0;
         ${variation}
         diffuseColor.rgb *= clamp(shade, 0.86, 1.12);`,
      )
  }
  mat.customProgramCacheKey = () => `castle-v83-finish-${kind}`
  mat.needsUpdate = true
}

function desiredPixelRatio(requested: number): number {
  const base = Math.min(requested, 2)
  if (qualityTier === 'fast') return 1
  if (qualityTier === 'balanced') return Math.min(base, 1.5)
  return base
}

function disposePostProcessing(): void {
  if (!composer) return
  composer.passes.forEach((pass) => pass.dispose())
  composer.dispose()
  composer = null
  aoPass = null
  bloomPass = null
}

/** Route the shared loop through the composer while keeping direct render as fallback. */
let lastRenderStats = { drawCalls: 0, triangles: 0 }

function realInfoProxy(info: WebGLRenderer['info']): WebGLRenderer['info'] {
  return new Proxy(info, {
    get(target, prop) {
      if (prop !== 'render') {
        const value = Reflect.get(target, prop, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const renderInfo = target.render
      return new Proxy(renderInfo, {
        get(renderTarget, renderProp) {
          if (renderProp === 'calls' && lastRenderStats.drawCalls > 1) return lastRenderStats.drawCalls
          if (renderProp === 'triangles' && lastRenderStats.triangles > 1) return lastRenderStats.triangles
          const value = Reflect.get(renderTarget, renderProp, renderTarget)
          return typeof value === 'function' ? value.bind(renderTarget) : value
        },
      })
    },
  })
}

function createRenderProxy(real: WebGLRenderer): WebGLRenderer {
  return new Proxy(real, {
    get(target, prop) {
      if (prop === 'setPixelRatio') {
        return (value: number) => {
          const ratio = desiredPixelRatio(value)
          target.setPixelRatio(ratio)
          composer?.setPixelRatio(ratio)
        }
      }
      if (prop === 'setSize') {
        return (width: number, height: number, updateStyle?: boolean) => {
          target.setSize(width, height, updateStyle)
          composer?.setSize(width, height)
        }
      }
      if (prop === 'render') {
        return (renderScene: Scene, renderCamera: PerspectiveCamera) => {
          if (!composer) {
            target.render(renderScene, renderCamera)
            lastRenderStats = {
              drawCalls: target.info.render.calls,
              triangles: target.info.render.triangles,
            }
            return
          }
          try {
            const originalRender = target.render.bind(target)
            target.render = (scene, cameraToUse) => {
              originalRender(scene, cameraToUse)
              if (target.info.render.calls > 1) {
                lastRenderStats = {
                  drawCalls: target.info.render.calls,
                  triangles: target.info.render.triangles,
                }
              }
            }
            try {
              composer.render(1 / 60)
            } finally {
              target.render = originalRender
            }
          } catch {
            console.warn('[CastlePanorama] composer failed; using direct rendering')
            disposePostProcessing()
            target.render(renderScene, renderCamera)
          }
        }
      }
      if (prop === 'info') {
        return realInfoProxy(target.info)
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  }) as WebGLRenderer
}

/** Drop the pixel ratio one tier; stable (hysteresis, cooldown) adjustments. */
function applyQualityTier(tier: QualityTier): void {
  if (!renderer) return
  qualityTier = tier
  lastTierChange = performance.now()
  if (tier === 'fast') disposePostProcessing()
  if (aoPass) aoPass.enabled = tier === 'high'
  if (bloomPass) {
    bloomPass.strength = tier === 'high' ? 0.14 : 0.08
    if (renderScene) applySelectiveBloom(renderScene, bloomPass.strength)
  }
  renderer.setPixelRatio(desiredPixelRatio(window.devicePixelRatio))
  const container = containerRef.value
  if (composer && container) composer.setSize(container.clientWidth, container.clientHeight)
}

/** Feed each frame's cost; step down after a sustained slow streak only. */
function trackFrameCost(deltaMs: number): void {
  frameCostEMA = frameCostEMA * 0.9 + deltaMs * 0.1
  const budget = 26 // ~38fps before degrading
  if (frameCostEMA > budget) slowFrameStreak += 1
  else if (frameCostEMA < budget * 0.6) slowFrameStreak = Math.max(0, slowFrameStreak - 1)
  const cooldown = performance.now() - lastTierChange > 4000
  if (slowFrameStreak > 120 && cooldown) {
    slowFrameStreak = 0
    stepDownQualityTier()
  }
}

function stepDownQualityTier(): void {
  if (qualityTier === 'high') applyQualityTier('balanced')
  else if (qualityTier === 'balanced') applyQualityTier('fast')
}

/** Selectively brighten emissive accents without a full-screen glow. */
function applySelectiveBloom(scene: Scene, strength: number): void {
  // Keep the boost bounded: an unbounded emissive multiplier made the
  // fountain crystal clip to a solid white disk in the v49 screenshot.
  const threshold = 0.92 / Math.max(strength, 0.001)
  scene.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    const type = String(mesh.userData?.type ?? '')
    if (type.startsWith('fountain') || /water|lake|stream|river/.test(type)) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    materials.forEach((material) => {
      if (!material || !('emissive' in material)) return
      const source = material.userData.baseEmissiveIntensity
      const base = typeof source === 'number'
        ? source
        : Number((material as { emissiveIntensity?: number }).emissiveIntensity ?? 0)
      if (typeof source !== 'number') material.userData.baseEmissiveIntensity = base
      const emissive = (material as { emissive?: { r: number; g: number; b: number } }).emissive
      const luminance = emissive ? emissive.r * 0.2126 + emissive.g * 0.7152 + emissive.b * 0.0722 : 0
      const boost = Math.min(luminance * threshold, 0.18)
      ;(material as { emissiveIntensity?: number }).emissiveIntensity = Math.min(base + boost, 0.45)
    })
  })
}

const towerLabels = ref<CastleTowerLabel[]>([])
let labelUpdateFrame = 0

/**
 * Camera modes: auto-fit on first entry, manual explore after any user
 * gesture, subject focus after a tower selection. Component re-renders,
 * progress updates and detail panels must not reset a manual camera.
 */
export type CameraMode = 'auto-fit' | 'manual' | 'subject-focus'
const cameraMode = ref<CameraMode>('auto-fit')

/** Relative zoom shown on the toolbar (1 = auto-fit framing). */
const zoomLevel = ref(1)
let autoFitRadius = 20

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

/** Short landmark name used on the floating plaque, matching the reference art. */
const landmarkLabel = (subject: string): string => {
  const key = `learning.castle3d.landmark.${subject}`
  return t(key, subjectLabel.value[subject] ?? subject)
}

/** Storybook plaque colors for the eight subjects called out in the brief. */
const TOWER_LABEL_ACCENTS: Record<string, string> = {
  chinese: '#c85d5d',
  mathematics: '#4f78c4',
  math: '#4f78c4',
  english: '#8b74c4',
  ethics_law: '#d3a15c',
  politics: '#d3a15c',
  art: '#d97591',
  music: '#b06fc4',
  pe_health: '#63b79b',
  physical_education: '#63b79b',
  personal_social: '#d6a45c',
  information_technology: '#4aa6b8',
  computing: '#4aa6b8',
  geography: '#3f9fb8',
  history: '#c27a4a',
  science: '#6f88c9',
  biology: '#6fae65',
}

type AddonPass = { dispose: () => void }

/**
 * WebGL2-only post pipeline. GTAO is optional; bloom and output are the
 * baseline. Any construction/render failure leaves the direct renderer path
 * intact, so the 3D view never depends on an addon working.
 */
async function setupPostProcessing(
  THREE: typeof import('three'),
  realRenderer: WebGLRenderer,
  targetScene: Scene,
  targetCamera: PerspectiveCamera,
  width: number,
  height: number,
  generation: number,
): Promise<void> {
  if (qualityTier === 'fast' || typeof WebGL2RenderingContext === 'undefined') return
  if (!realRenderer.capabilities.isWebGL2) return

  let nextComposer: EffectComposer | null = null
  const nextPasses: AddonPass[] = []
  try {
    const [
      { EffectComposer },
      { RenderPass },
      { GTAOPass },
      { UnrealBloomPass },
      { OutputPass },
    ] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'),
      import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/GTAOPass.js'),
      import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
    ])
    if (generation !== mountGeneration) return

    const supportsMsaa = realRenderer.capabilities.maxSamples >= 4
    const supportsHalfFloat =
      realRenderer.extensions.has('EXT_color_buffer_float') ||
      realRenderer.extensions.has('EXT_color_buffer_half_float')
    const target = new THREE.WebGLRenderTarget(width, height, {
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: supportsMsaa ? 4 : 0,
    })
    nextComposer = new EffectComposer(realRenderer, target)
    nextComposer.setPixelRatio(desiredPixelRatio(window.devicePixelRatio))
    nextComposer.setSize(width, height)

    const renderPass = new RenderPass(targetScene, targetCamera)
    nextComposer.addPass(renderPass)
    nextPasses.push(renderPass)

    let nextAoPass: GTAOPass | null = null
    if (qualityTier === 'high') {
      try {
        const candidate = new GTAOPass(targetScene, targetCamera, width, height)
        candidate.output = GTAOPass.OUTPUT.Default
        candidate.blendIntensity = 0.72
        candidate.updateGtaoMaterial({ radius: 0.5, samples: 12, scale: 1.05, thickness: 1.2 })
        candidate.updatePdMaterial({ radius: 5, samples: 8, rings: 2 })
        nextComposer.addPass(candidate)
        nextPasses.push(candidate)
        nextAoPass = candidate
      } catch {
        // AO is optional; the bloom-only pipeline stays stable.
      }
    }

    const nextBloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.08, 0.18, 1.25)
    nextComposer.addPass(nextBloomPass)
    nextPasses.push(nextBloomPass)

    const outputPass = new OutputPass()
    nextComposer.addPass(outputPass)
    nextPasses.push(outputPass)

    composer = nextComposer
    aoPass = nextAoPass
    bloomPass = nextBloomPass
    applyQualityTier(qualityTier)
  } catch {
    nextPasses.forEach((pass) => pass.dispose())
    nextComposer?.dispose()
    composer = null
    aoPass = null
    bloomPass = null
  }
}

async function mount(): Promise<void> {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return
  const generation = ++mountGeneration

  const THREE = await import('three')
  const { initRapier } = await import('@/physics/rapierWorld')
  await initRapier()
  if (generation !== mountGeneration) return

  const width = container.clientWidth
  const height = container.clientHeight

  // Scene — a procedural sky dome keeps the illustration-like blue/green
  // atmosphere without any static background image.
  const newScene = new THREE.Scene()
  renderScene = newScene
  newScene.background = new THREE.Color('#5aa6e0')
  // Warm haze blends the painted ridge into the sky instead of ending in a
  // crisp cut-out; the near edge stays beyond the plaza and town.
  newScene.fog = new THREE.Fog('#bed3ca', 150, 240)
  newScene.environmentIntensity = 0
  skyGroup = new THREE.Group()
  skyGroup.userData.type = 'sky'
  const skyGeometry = new THREE.SphereGeometry(90, 32, 16)
  const skyPositions = skyGeometry.getAttribute('position')
  const skyColors: number[] = []
  const skyZenith = new THREE.Color('#0f6bb0')
  const skyMid = new THREE.Color('#3d96d2')
  const skyBottom = new THREE.Color('#82c5bd')
  const skyHorizon = new THREE.Color('#ffd39a')
  for (let i = 0; i < skyPositions.count; i++) {
    const t = (skyPositions.getY(i) / 90 + 1) / 2
    const upper = Math.max(0, Math.min(1, (t - 0.5) / 0.5))
    const lower = Math.max(0, Math.min(1, t / 0.5))
    const skyColor = upper > 0
      ? skyMid.clone().lerp(skyZenith, Math.pow(upper, 0.8))
      : skyBottom.clone().lerp(skyMid, lower)
    const horizonBand = Math.max(0, 1 - Math.abs(t - 0.53) / 0.17)
    skyColor.lerp(skyHorizon, Math.pow(horizonBand, 1.35) * 0.82)
    skyColors.push(skyColor.r, skyColor.g, skyColor.b)
  }
  skyGeometry.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3))
  const skyDome = new THREE.Mesh(
    skyGeometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  )
  skyDome.renderOrder = -100
  skyGroup.add(skyDome)

  // Three cloud bands keep the sky readable at the default camera angle:
  // a thin far haze, the original mid puffs and a few larger warm-lit near
  // puffs. All sit inside the NDC band confirmed visible in v40.
  const cloudMaterials = ['#fcfdff', '#f3f8ff', '#dce9f6'].map(
    (color) => new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  )
  const cloudHazeMaterial = new THREE.MeshBasicMaterial({
    color: '#f1f4f3',
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  const cloudWarmMaterial = new THREE.MeshBasicMaterial({
    color: '#ffdfb8',
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  const cloudSoftMaterial = new THREE.MeshBasicMaterial({
    color: '#f4f9ff',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  const cloudPuffGeometry = new THREE.SphereGeometry(1, 10, 8)
  const addCloudPuff = (
    cloud: Group,
    dx: number,
    dy: number,
    sx: number,
    sy: number,
    scale: number,
    material: Material,
  ): void => {
    const puff = new THREE.Mesh(cloudPuffGeometry, material)
    puff.position.set(dx * scale, dy * scale, 0)
    puff.scale.set(sx * scale, sy * scale, 0.5 * scale)
    cloud.add(puff)
  }

  // Far haze: long flattened strips tucked between the mid clouds.
  const hazeGeometry = new THREE.SphereGeometry(1, 10, 6)
  for (const [x, y, z, width] of [
    [-26, 7.6, -43, 6.2],
    [-1, 8.0, -46, 8.2],
    [26, 7.4, -44, 6.6],
  ] as const) {
    const haze = new THREE.Group()
    for (const [dx, dy, sx, sy] of [
      [-0.55, 0, 0.72, 0.2],
      [0, 0.08, 1, 0.28],
      [0.55, -0.02, 0.68, 0.18],
    ] as const) {
      const puff = new THREE.Mesh(hazeGeometry, cloudHazeMaterial)
      puff.position.set(dx * width, dy * width, 0)
      puff.scale.set(sx * width, sy * width, 0.3 * width)
      haze.add(puff)
    }
    haze.position.set(x, y, z)
    haze.userData.cloud = true
    skyGroup?.add(haze)
  }

  // Mid fluffy clouds: the v40 silhouettes, unchanged in screen position.
  const clouds: Array<[number, number, number, number]> = [
    [-19, 6, -32, 2.4],
    [-7, 6, -38, 2.0],
    [10, 6, -34, 2.2],
    [22, 6, -30, 1.8],
  ]
  clouds.forEach(([x, y, z, scale], index) => {
    const cloud = new THREE.Group()
    for (const [dx, dy, sx, sy] of [
      [-1.4, -0.08, 0.72, 0.38],
      [-0.7, 0.22, 0.92, 0.52],
      [0.15, 0.38, 1.18, 0.62],
      [0.95, 0.12, 0.88, 0.46],
      [1.45, -0.1, 0.62, 0.32],
    ] as const) {
      addCloudPuff(
        cloud,
        dx,
        dy,
        sx,
        sy,
        scale,
        cloudMaterials[(index + Math.round(dx * 2)) % cloudMaterials.length],
      )
    }
    // v42: a few low-opacity edge puffs soften the silhouette without
    // changing the band already verified visible at the default camera.
    addCloudPuff(cloud, -1.75, 0.12, 0.44, 0.24, scale, cloudSoftMaterial)
    addCloudPuff(cloud, 1.0, 0.4, 0.62, 0.3, scale, cloudSoftMaterial)
    addCloudPuff(cloud, 1.8, 0.0, 0.38, 0.2, scale, cloudSoftMaterial)
    addCloudPuff(cloud, -0.3, -0.2, 0.6, 0.22, scale, cloudWarmMaterial)
    addCloudPuff(cloud, 1.35, 0.14, 0.42, 0.18, scale, cloudSoftMaterial)
    cloud.position.set(x, y, z)
    cloud.userData.cloud = true
    skyGroup?.add(cloud)
  })

  // A small extra layer of soft puffs fills the gap between the mid clouds.
  for (const [x, y, z, scale] of [
    [-2.5, 6.4, -35, 1.35],
    [16, 6.2, -33, 1.2],
  ] as const) {
    const cloud = new THREE.Group()
    for (const [dx, dy, sx, sy] of [
      [-0.45, 0.02, 0.72, 0.3],
      [0.25, 0.2, 0.8, 0.34],
      [0.7, -0.05, 0.42, 0.18],
    ] as const) {
      addCloudPuff(cloud, dx, dy, sx, sy, scale, cloudSoftMaterial)
    }
    cloud.position.set(x, y, z)
    cloud.userData.cloud = true
    skyGroup?.add(cloud)
  }

  // Near puffs: larger and slightly warm underneath, kept above the ridge.
  for (const [x, y, z, scale] of [
    [-12.5, 5.2, -26, 2.0],
    [16.5, 5.4, -27, 2.2],
  ] as const) {
    const cloud = new THREE.Group()
    const puffs: Array<[number, number, number, number]> = [
      [-1.0, -0.02, 0.82, 0.38],
      [-0.3, 0.26, 1.05, 0.55],
      [0.5, 0.18, 0.95, 0.5],
      [1.1, -0.06, 0.7, 0.34],
    ]
    puffs.forEach(([dx, dy, sx, sy], index) => {
      addCloudPuff(cloud, dx - 0.14, dy + 0.05, sx * 0.74, sy * 0.78, scale, cloudSoftMaterial)
      addCloudPuff(cloud, dx + 0.18, dy - 0.02, sx * 0.7, sy * 0.72, scale, cloudMaterials[index % cloudMaterials.length])
      if (index % 2 === 0) {
        addCloudPuff(cloud, dx, dy - 0.26, sx * 0.9, sy * 0.42, scale, cloudWarmMaterial)
        addCloudPuff(cloud, dx + 0.12, dy - 0.42, sx * 0.56, sy * 0.28, scale, cloudWarmMaterial)
      }
    })
    cloud.position.set(x, y, z)
    cloud.userData.cloud = true
    skyGroup?.add(cloud)
  }

  // A very faint rainbow halo behind and above the keep. MeshBasicMaterial
  // keeps it unaffected by lighting; opacity keeps it from stealing focus.
  const rainbowColors = ['#ef8b8b', '#f1c868', '#8fce86', '#79b7e0', '#b79bd6']
  rainbowColors.forEach((color, index) => {
    const radius = 9.2 + index * 0.26
    const points: Vector3[] = []
    for (let step = 0; step <= 32; step++) {
      const angle = Math.PI * (step / 32)
      points.push(new Vector3(
        Math.cos(angle) * radius,
        10.4 + Math.sin(angle) * radius * 0.68,
        -13.5 - index * 0.04,
      ))
    }
    const arc = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.17, 5, false),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    )
    arc.renderOrder = -1
    arc.userData.rainbow = true
    skyGroup?.add(arc)
  })

  newScene.add(skyGroup)

  // Camera
  const narrow = width < 700
  const newCamera = new THREE.PerspectiveCamera(narrow ? 58 : 46, width / height, 0.1, 200)
  camera = newCamera

  // Renderer
  const isSmallDevice =
    window.innerWidth < 640 || (navigator.hardwareConcurrency ?? 8) <= 4
  const newRenderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  qualityTier = isSmallDevice ? 'balanced' : 'high'
  newRenderer.setPixelRatio(desiredPixelRatio(window.devicePixelRatio))
  newRenderer.toneMapping = THREE.ACESFilmicToneMapping
  newRenderer.outputColorSpace = THREE.SRGBColorSpace
  renderer = createRenderProxy(newRenderer)
  newRenderer.setSize(width, height)
  newRenderer.toneMappingExposure = 1.02
  newRenderer.outputColorSpace = THREE.SRGBColorSpace
  newRenderer.shadowMap.enabled = true
  newRenderer.shadowMap.type = THREE.PCFShadowMap

  // Brighten the lit faces with a warm key while the cool sky fill and a
  // restrained hemisphere keep contact shadows from turning into black facets.
  newScene.add(new THREE.HemisphereLight(0xdde8f9, 0x77764f, 0.32))
  newScene.add(new THREE.AmbientLight(0xfff4de, 0.028))
  const dirLight = new THREE.DirectionalLight(0xffd9a0, 3.9)
  dirLight.position.set(-14, 7.2, 10)
  dirLight.castShadow = true
  dirLight.shadow.mapSize.set(isSmallDevice ? 2048 : 4096, isSmallDevice ? 2048 : 4096)
  dirLight.shadow.camera.left = -22
  dirLight.shadow.camera.right = 22
  dirLight.shadow.camera.top = 22
  dirLight.shadow.camera.bottom = -22
  dirLight.shadow.camera.near = 0.5
  dirLight.shadow.camera.far = 55
  dirLight.shadow.bias = -0.00018
  dirLight.shadow.normalBias = 0.012
  newScene.add(dirLight)
  const fillLight = new THREE.DirectionalLight(0x9dc6e8, 0.52)
  fillLight.position.set(12, 9, -10)
  newScene.add(fillLight)
  // Gentle warm back rim separates the keep and roof silhouettes from the
  // ridge without lifting exposure or washing out the facade.
  const rimLight = new THREE.DirectionalLight(0xffd4a2, 0.32)
  rimLight.position.set(4, 10, -16)
  newScene.add(rimLight)

  // Build castle. GLB landmarks are optional art overlays: if a model fails
  // to load, the original procedural buildings remain fully usable.
  const { loadCastleModels } = await import('./CastleModelAssets')
  const models = await loadCastleModels(props.castle)
  if (generation !== mountGeneration) {
    models.dispose()
    return
  }
  scene = buildCastleScene(props.castle, models, props.previewStage || undefined)
  newScene.add(scene.root)
  const townStage = props.previewStage || Math.max(
    1,
    ...props.castle.towers.map(buildingStage),
  )
  skyGroup?.children.forEach((child) => {
    if (child.userData.rainbow && townStage < 3) child.visible = false
    if (!child.userData.cloud) return
    child.userData.baseX = child.position.x
    child.userData.baseY = child.position.y
    child.userData.cloudIndex = scene!.animated.clouds.length
    scene!.animated.clouds.push(child)
  })

  // Finish existing tagged materials in place: cached procedural normal maps
  // add grain/specular break-up while keeping PBR lighting and the GLB shader
  // patches from CastleModelAssets untouched. Every material is visited once.
  const finished = new Set<Material>()
  scene.root.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const type = String(mesh.userData?.type ?? '')
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    materials.forEach((mat) => {
      if (!mat || finished.has(mat)) return
      finished.add(mat)
      // GLB clones arrived with `castleArt` and their shaders are owned by
      // CastleModelAssets; skip both normal maps and the variation patch here.
      if (mesh.userData?.castleArt) return
      if (type === 'mountain' || type === 'distant-mountain') {
        if (mat instanceof THREE.MeshBasicMaterial && mat.fog) {
          const mountainFog = type === 'distant-mountain' ? 0.58 : 0.3
          mat.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <fog_fragment>',
              `#include <fog_fragment>
               gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, ${mountainFog.toFixed(2)} * fogFactor);`,
            )
          }
          mat.customProgramCacheKey = () => `castle-mountain-fog-${mountainFog.toFixed(2)}`
          mat.needsUpdate = true
        }
      }
      if (!(mat instanceof MeshStandardMaterial)) return
      const water = /water|lake|stream|river|waterfall|fountain/.test(type)
      const foliage = /tree|foliage|shrub|flower|hedge|grass|vine|blossom/.test(type)
      const roof = /roof|spire|tower-cap/.test(type)
      const wood = /wood|bench|rail|deck|door|post|bridge/.test(type)
      const stone = /stone|plaza|bridge|stair|wall|paving|garden|building|keep|turret|hall|cliff|path|facade/.test(type)
      const ground = /ground|terrace|lawn/.test(type)
      const kind: FinishKind | null = water ? 'water' : foliage ? 'foliage' : roof ? 'roof' : wood ? 'wood' : stone ? 'stone' : ground ? 'ground' : null
      if (!kind) return
      const spec = FINISH_SPECS[kind]
      // Dedupe by material + finish, not just material. Shared materials that
      // reach multiple mesh types keep the first applied tag consistently.
      const tag = `castle-v83-${kind}`
      const previousTag = typeof mat.userData?.finishTag === 'string' ? mat.userData.finishTag : null
      if (previousTag) {
        if (previousTag !== tag) return
      } else {
        mat.userData.finishTag = tag
      }
      const finish = getFinishNormalMap(kind)
      if (!mat.normalMap) {
        mat.normalMap = finish
        mat.normalScale.set(spec.normalScale, spec.normalScale)
      }
      mat.roughness = Math.max(spec.roughness[0], Math.min(mat.roughness, spec.roughness[1]))
      applyFinishVariation(mat, kind)
    })
  })

  // Drop the newly mastered brick (F1). One brick only — the one on the
  // floor that owns `?new=`. Physics runs; the visual bounce respects
  // reduced-motion.
  if (props.newTopicId && props.newSubject) {
    void dropNewBrick()
  }

  // Camera controller — auto-framed to the castle's real bounds and the
  // space the surrounding UI actually leaves for the 3D view.
  cameraController = new CameraController(newCamera, computeAutoFitState(scene, width, height), {
    instant: reducedMotion.value,
    pinchZoom: true,
    wheelZoom: true,
    onUserInteract: () => {
      if (cameraMode.value === 'auto-fit') cameraMode.value = 'manual'
    },
  })
  syncAutoFitBaseline()
  cameraController.setPanoramaState(computeAutoFitState(scene, width, height))
  cameraController.enable(canvas)

  await setupPostProcessing(THREE, newRenderer, newScene, newCamera, width, height, generation)
  if (generation !== mountGeneration) return

  // Raycaster for picking
  raycaster = new THREE.Raycaster()

  // Pointer tracking for tap-to-select
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointerup', onPointerUp)

  // The shared handle owns the single rAF loop, resize observer, and
  // webglcontextlost listener.
  // Dev-only inspection hook: never registered in production builds.
  if (import.meta.env.DEV) {
    ;(window as unknown as { __castleScene?: unknown }).__castleScene = {
      scene,
      newScene,
      newCamera,
      newRenderer,
      renderProxy: renderer,
      cameraController,
      THREE,
    }
  }

  handle.mount(canvas, container, {
    THREE,
    scene: newScene,
    camera: newCamera,
    renderer: renderer,
    onFrame,
    onContextLost,
  })
  container.addEventListener('castle3d-resize', onContainerResize)
  lifecycleMounted = true
}

/**
 * Size changes (rotation, address bar, window resize): re-frame the
 * auto-fit view; manual and subject-focus views keep their target and
 * relative zoom so the user's camera is never reset by a re-render.
 */
function onContainerResize(): void {
  if (!cameraController || !scene || !containerRef.value) return
  // Keep the lens rule in sync with the container (narrow screens use a
  // wider FOV) — aspect alone does not survive a portrait/landscape flip.
  const cam = camera as { fov: number; updateProjectionMatrix: () => void } | null
  if (cam) {
    cam.fov = autoFovFor(containerRef.value.clientWidth, containerRef.value.clientHeight)
    cam.updateProjectionMatrix()
  }
  if (cameraMode.value === 'auto-fit' && scene) {
    const state = computeAutoFitState(
      scene,
      containerRef.value.clientWidth,
      containerRef.value.clientHeight,
    )
    cameraController.setPanoramaState(state)
    cameraController.transitionToPanorama()
    syncAutoFitBaseline()
  }
}

/**
 * Compute the panorama framing from the real scene bounds, the viewport
 * aspect and the space reserved by the HUD, bottom tab bar and safe areas.
 * Pure geometry: no device-type sniffing.
 *
 * The 3D subject must fit inside the *usable* screen band, not the whole
 * viewport. Vertical room is reduced by the reserved strips, which is
 * equivalent to a narrower vertical FOV; on portrait screens the horizontal
 * FOV is the smaller of the two, so both axes are checked.
 */
function computeAutoFitState(target: CastleScene, width: number, height: number): OrbitState {
  const bounds = getSubjectBounds(target)
  const vFovRad = (autoFovFor(width, height) * Math.PI) / 180
  const aspect = width / Math.max(1, height)
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect)

  // Strips the layout reserves around the 3D view.
  // The keep crest reaches about y=14; give the top margin a little more room
  // than the scenery-heavy bottom band so the palace crown is never clipped.
  const reservedTop = height < 700 ? 84 : 124
  const reservedBottom = height < 700 ? 62 : 86
  const usableHeight = Math.max(240, height - reservedTop - reservedBottom)
  const usableWidth = width
  // Scale the half-angles by the usable fraction of each axis.
  const vScale = usableHeight / height
  const hScale = usableWidth / width
  const usableVFovHalf = Math.atan(Math.tan(vFovRad / 2) * vScale)
  const usableHFovHalf = Math.atan(Math.tan(hFovRad / 2) * hScale)

  // The island disk is centred at the world origin. Subject bounds alone are
  // skewed by peripheral plots, so using their centre as the orbit target left
  // the near shoreline outside the viewport. Frame the island disk explicitly
  // and keep the central palace crown inside the vertical margins.
  const halfHeight = (bounds.size.y / 2) * 1.35
  const halfWidth = (Math.max(bounds.size.x, bounds.size.z) / 2) * 1.35
  // The island disk is ~31.3 units across on the diagonal. Its near rim is
  // much closer to the camera than the subject centre, so framing by the
  // subject box alone clips the foreground shoreline.
  const islandHalfWidth = 22.1
  const radius = Math.max(
    halfHeight / Math.tan(usableVFovHalf),
    halfWidth / Math.tan(usableHFovHalf),
    islandHalfWidth / Math.tan(usableHFovHalf),
    32,
  ) * (width < 700 ? 0.84 : 1.25)
  return {
    radius,
    theta: 0,
    phi: Math.PI / 3.9,
    target: new Vector3(0, 1.2, 0),
  }
}

/** A wider lens on narrow screens keeps the whole kingdom in frame. */
function autoFovFor(width: number, height: number): number {
  return width < 700 ? 58 : 46
}

/** Track the auto-fit radius so the toolbar can show relative zoom. */
function syncAutoFitBaseline(): void {
  if (!cameraController) return
  autoFitRadius = cameraController.getRadius()
  zoomLevel.value = 1
}

let lastFrameNow = 0
function onFrame(now = 0): void {
  const frameDeltaSeconds = lastFrameNow ? Math.min((now - lastFrameNow) / 1000, 0.05) : 1 / 60
  if (lastFrameNow) trackFrameCost(now - lastFrameNow)
  lastFrameNow = now
  // Handle pending tap
  if (pointerNdc && scene && camera && raycaster) {
    handlePick()
    pointerNdc = null
  }

  if (scene && !reducedMotion.value) {
    sceneTime = now / 1000
    renderScene?.traverse((object) => {
      if (object.userData.fountainJet) {
        object.scale.y = 0.82 + Math.sin(sceneTime * 3.4) * 0.12
      }
      const dropIndex = object.userData.fountainDrop
      if (typeof dropIndex === 'number') {
        const phase = (sceneTime * 0.85 + dropIndex / 12) % 1
        object.position.y = 2.42 - phase * 1.02
        const spread = 0.12 + phase * 0.34
        object.position.x = Math.cos((dropIndex / 12) * Math.PI * 2) * spread
        object.position.z = 1.6 + Math.sin((dropIndex / 12) * Math.PI * 2) * spread
      }
    })
    scene.animated.flags.forEach((flag, index) => {
      // The pole end stays fixed; only the free cloth edge deforms.
      const mesh = flag as Mesh
      const positions = mesh.geometry.getAttribute('position') as BufferAttribute | undefined
      if (!positions) return
      if (!mesh.userData.baseFlagPositions) {
        mesh.userData.baseFlagPositions = new Float32Array(positions.array as Float32Array)
      }
      const base = mesh.userData.baseFlagPositions as Float32Array
      // BoxGeometry is 0.52 wide and 0.035 deep; the +Z face holds the cloth.
      for (let i = 0; i < positions.count; i += 1) {
        if (base[i * 3 + 2] <= 0) continue
        const baseX = base[i * 3]
        const factor = Math.max(0, (baseX + 0.26) / 0.52)
        positions.setZ(i, base[i * 3 + 2] + Math.sin(sceneTime * 4.2 + index + baseX * 9) * 0.11 * factor)
        positions.setY(i, base[i * 3 + 1] + Math.sin(sceneTime * 3.1 + index + baseX * 6) * 0.04 * factor)
      }
      positions.needsUpdate = true
    })
    scene.animated.clouds.forEach((cloud, index) => {
      const baseX = typeof cloud.userData.baseX === 'number' ? cloud.userData.baseX : cloud.position.x
      const baseY = typeof cloud.userData.baseY === 'number' ? cloud.userData.baseY : cloud.position.y
      cloud.position.x = baseX + Math.sin(sceneTime * 0.07 + index * 1.7) * (0.7 + index % 3 * 0.25)
      cloud.position.y = baseY + Math.sin(sceneTime * 0.35 + index) * 0.05
    })
    castleWindUniform.value = sceneTime * 1.15
    scene.animated.ripples.forEach((ripple, index) => {
      const phase = (sceneTime * 0.55 + index / 3) % 1
      const rippleIndex = typeof ripple.userData.rippleIndex === 'number' ? ripple.userData.rippleIndex : index
      const scale = 0.35 + phase * 0.9
      ripple.scale.setScalar(scale)
      const mat = (ripple as Mesh).material as MeshBasicMaterial
      mat.opacity = 0.48 * (1 - phase)
      ripple.userData.rippleIndex = rippleIndex
    })
    scene.animated.waterHighlights.forEach((highlight, index) => {
      const angle = (highlight.userData.baseAngle as number) + sceneTime * 0.055
      const radius = highlight.userData.baseRadius as number
      highlight.position.x = Math.cos(angle) * radius
      highlight.position.z = Math.sin(angle) * radius
      highlight.rotation.y = -angle
      const mat = (highlight as Mesh).material as MeshBasicMaterial
      mat.opacity = 0.18 + Math.max(0, Math.sin(sceneTime * 1.2 + index * 0.8)) * 0.16
    })
    scene.animated.smoke.forEach((smoke, index) => {
      const phase = (sceneTime * 0.28 + index * 0.33) % 1
      const baseX = typeof smoke.userData.baseX === 'number' ? smoke.userData.baseX : smoke.position.x
      const baseY = typeof smoke.userData.baseY === 'number' ? smoke.userData.baseY : smoke.position.y
      smoke.userData.baseX = baseX
      smoke.userData.baseY = baseY
      smoke.position.y = baseY + phase * 2.2
      smoke.position.x = baseX + Math.sin(sceneTime * 0.8 + index) * phase * 0.36
      smoke.children.forEach((puff, childIndex) => {
        puff.scale.setScalar(0.6 + ((phase + childIndex * 0.2) % 1) * 0.8)
      })
    })
    scene.animated.butterflies.forEach((butterfly, index) => {
      const baseX = -8 + index * 4
      const baseZ = 5.5 + (index % 2) * 1.6
      butterfly.position.x = baseX + Math.sin(sceneTime * 0.7 + index) * 0.55
      butterfly.position.y = 1.25 + Math.sin(sceneTime * 2.4 + index) * 0.18
      butterfly.position.z = baseZ + Math.cos(sceneTime * 0.6 + index) * 0.35
      butterfly.rotation.y = sceneTime * 0.8 + index
    })
    scene.animated.birds.forEach((bird, index) => {
      bird.position.x = -7 + index * 6 + Math.sin(sceneTime * 0.25 + index) * 2.2
      bird.position.y = 8.5 + index * 0.6 + Math.sin(sceneTime * 0.8 + index) * 0.25
      bird.children.forEach((wing, side) => {
        wing.rotation.z = (side === 0 ? -1 : 1) * (0.18 + Math.sin(sceneTime * 6 + index) * 0.28)
      })
    })
  }

  // Advance the drop-physics world once per rendered frame. Other 3D
  // challenges do this in their own loops; the castle needs it for the
  // one-shot brick animation on first mastery.
  if (dropAbort) stepPhysics(frameDeltaSeconds)

  // Update tower label positions; rendering is done by the lifecycle handle
  // after the shared clock has ticked.
  updateOverlayLabels()
  if (labelUpdateFrame % 10 === 0 && cameraController) {
    zoomLevel.value = Math.max(0.1, autoFitRadius / Math.max(1, cameraController.getRadius()))
  }
  labelUpdateFrame += 1
}

let pointerDownAt: { x: number; y: number; time: number } | null = null
let lastTapAt: { x: number; y: number; time: number; subject: string | null } | null = null

function onPointerDown(e: PointerEvent): void {
  pointerDownAt = { x: e.clientX, y: e.clientY, time: performance.now() }
}

function onPointerUp(e: PointerEvent): void {
  const canvas = canvasRef.value
  const down = pointerDownAt
  pointerDownAt = null
  if (!canvas || !down) return
  // Orbiting and pinch gestures end with a pointerup too. Only treat a short,
  // nearly stationary press as a building tap.
  const travel = Math.hypot(e.clientX - down.x, e.clientY - down.y)
  if (travel > 8 || performance.now() - down.time > 600) return

  // Double-tap zooms into the tapped building when the first tap hit one.
  const now = performance.now()
  if (
    lastTapAt &&
    now - lastTapAt.time < 350 &&
    Math.hypot(e.clientX - lastTapAt.x, e.clientY - lastTapAt.y) < 24 &&
    lastTapAt.subject
  ) {
    void focusTowerLocal(lastTapAt.subject)
    lastTapAt = null
    return
  }
  lastTapAt = {
    x: e.clientX,
    y: e.clientY,
    time: now,
    subject: null,
  }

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
  group.updateMatrixWorld(true)

  // The renderer batches all progress bricks into one mesh per subject.
  // Create a single temporary physical brick for the animation, then simply
  // hide it on settle: the merged batch already shows the mastered brick at
  // its final position, so no scene rebuild (and no double-render) is needed.
  const brick = new Mesh(
    new BoxGeometry(0.3, 0.2, 0.3),
    new MeshStandardMaterial({ color: '#f6d37c', roughness: 0.7 }),
  )
  brick.userData = { type: 'brick', floorIndex, subject }
  scene.root.add(brick)

  const { getWorld } = await import('@/physics/rapierWorld')
  const { animateBrickDrop } = await import('./BrickDropAnimation')
  const world = getWorld()

  const floorCount = Math.max(1, tower.floors.length)
  const rowGap = Math.min(0.34, 3.4 / floorCount)
  const targetWorld = new Vector3(
    0,
    0.5 + floorIndex * 0.006,
    2.1 + floorIndex * rowGap,
  )
  group.localToWorld(targetWorld)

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
    // Drop aborted or world freed on teardown — the merged batch remains.
  } finally {
    brick.visible = false
    brick.geometry.dispose()
    const material = brick.material as MeshStandardMaterial
    material.dispose()
    scene.root.remove(brick)
  }
}

function handlePick(): void {
  if (!pointerNdc || !camera || !raycaster || !scene) return

  const THREE_raycaster = raycaster as {
    setFromCamera: (coords: { x: number; y: number }, cam: unknown) => void
    intersectObjects: (objs: unknown[], recursive: boolean) => Array<{ object: unknown }>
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
  // The GLB landmark sits in the same tower group and inherits its subject tag.
  // HUD overlays are DOM and cannot intercept canvas picking here.
  const towerHits = THREE_raycaster.intersectObjects([scene.root], true)
  const hit = towerHits.find((entry) => {
    const subject = (entry.object as { userData?: { subject?: string } }).userData?.subject
    return Boolean(subject && scene?.towers.has(subject))
  })
  if (hit) {
    const subject = (hit.object as { userData: { subject: string } }).userData.subject
    if (lastTapAt && performance.now() - lastTapAt.time < 400) lastTapAt.subject = subject
    selectedTower.value = subject
    emit('towerSelect', subject)
  }
}

function updateOverlayLabels(): void {
  if (!scene || !camera || !containerRef.value) return
  if (window.innerWidth < 640 && labelUpdateFrame++ % 2 === 1) return
  const container = containerRef.value
  const width = container.clientWidth
  const height = container.clientHeight
  if (width <= 0 || height <= 0) return
  if (width < 700) {
    towerLabels.value = []
    return
  }

  const cam = camera as Parameters<typeof projectCastleTowerLabels>[1]
  cam.updateMatrixWorld()

  const anchors = Array.from(scene.towers, ([subject, group]) => towerTopAnchor(group, subject))
  const ordered = anchors.filter((anchor) => FEATURED_LABEL_ORDER.includes(anchor.subject as never))
  const labels = ordered.length >= 6 ? ordered : anchors

  towerLabels.value = projectCastleTowerLabels(
    labels,
    cam,
    { width, height },
    selectedTower.value,
  ).map((label) => {
    const tower = props.castle.towers.find((tw) => tw.subject === label.id)
    return {
      id: label.id,
      screenX: label.screenX,
      screenY: label.screenY,
      name: landmarkLabel(label.id),
      icon: getContinentTheme(label.id).icon,
      // v63: keep the 44px geometry/collision untouched; strengthen the
      // plaque hierarchy through the accent color and the child's CSS.
      accent: TOWER_LABEL_ACCENTS[label.id] ?? '#d4a85f',
      levelLabel: t('learning.castle3d.levelBadge', { level: tower ? buildingStage(tower) : 1 }),
      mastered: tower?.mastered_count ?? 0,
      total: tower?.total_count ?? 0,
      selected: label.id === selectedTower.value,
    }
  })
}

const fullscreenSupported = typeof document !== 'undefined' && Boolean(document.documentElement.requestFullscreen)
const isFullscreen = ref(false)
const onFullscreenChange = (): void => {
  isFullscreen.value = Boolean(document.fullscreenElement)
}
document.addEventListener('fullscreenchange', onFullscreenChange)

function onToolbarZoom(factor: number): void {
  cameraMode.value = 'manual'
  cameraController?.zoomBy(factor)
}

async function onToolbarPanorama(): Promise<void> {
  cameraMode.value = 'auto-fit'
  await onToolbarAutoFit()
}

async function onToolbarReset(): Promise<void> {
  cameraMode.value = 'auto-fit'
  selectedTower.value = null
  await onToolbarAutoFit()
}

async function onToolbarAutoFit(): Promise<void> {
  if (!cameraController || !scene || !containerRef.value) return
  cameraMode.value = 'auto-fit'
  const state = computeAutoFitState(
    scene,
    containerRef.value.clientWidth,
    containerRef.value.clientHeight,
  )
  cameraController.setPanoramaState(state)
  await cameraController.transitionToPanorama()
  syncAutoFitBaseline()
}

async function onToolbarFullscreen(): Promise<void> {
  const root = containerRef.value?.closest('.castle3d-stage') ?? containerRef.value
  if (!root || !fullscreenSupported) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await root.requestFullscreen()
  } catch {
    // Fullscreen can be refused (iframe policy); the panorama stays usable.
  }
}

/** Shared building close-up: frame the model's real bounds and set mode. */
async function focusTowerLocal(subject: string): Promise<void> {
  if (!cameraController || !scene) return
  const group = scene.towers.get(subject)
  if (!group) return
  group.updateMatrixWorld(true)
  const box = new Box3().setFromObject(group)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const height = Math.max(size.y, size.x * 0.75, 3)
  await cameraController.transitionToTower(center, height * 1.25)
  cameraMode.value = 'subject-focus'
  selectedTower.value = subject
}

function onVisibilityChange(): void {
  if (!lifecycleMounted || contextLost) return
  handle.setDocumentVisibilityPaused(document.hidden)
}

function teardown(): void {
  mountGeneration++
  handle.destroy()
  lifecycleMounted = false
  document.removeEventListener('visibilitychange', onVisibilityChange)

  // Stop any in-flight brick drop before the world is torn down
  dropAbort?.abort()
  dropAbort = null

  const canvas = canvasRef.value
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointerup', onPointerUp)
  }
  containerRef.value?.removeEventListener('castle3d-resize', onContainerResize)
  document.removeEventListener('fullscreenchange', onFullscreenChange)

  if (cameraController) {
    cameraController.dispose(canvas ?? undefined)
    cameraController = null
  }

  if (renderScene) renderScene.environment = null

  if (scene) {
    disposeScene(scene)
    scene = null
  }
  renderScene = null

  if (skyGroup) {
    skyGroup.traverse((obj) => {
      const mesh = obj as Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const mat = mesh.material as Material | Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
      else mat?.dispose()
    })
    skyGroup.parent?.remove(skyGroup)
    skyGroup = null
  }

  disposePostProcessing()

  if (renderer) {
    renderer.dispose()
    renderer.forceContextLoss()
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
    await focusTowerLocal(subject)
  },
  /** Return to the full panorama view. */
  resetCamera: async (): Promise<void> => {
    await onToolbarAutoFit()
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

/* v63 plaque legibility: scoped deep selectors only — the child component,
   its 44px hit target and projection logic stay untouched. */
.castle-panorama :deep(.castle-tower-label) {
  opacity: 1;
  border-color: #7d4f1f;
  background: linear-gradient(180deg, #ffe9b4 0%, #e3b96e 48%, #bd883f 100%);
  box-shadow:
    inset 0 1px 0 rgb(255 249 222 / 95%),
    inset 0 -2px 0 rgb(92 56 20 / 34%),
    0 3px 0 #6d4720,
    0 8px 14px rgb(62 36 10 / 32%);
}

.castle-panorama :deep(.castle-tower-label__name) {
  color: #3d2109;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.02em;
  text-shadow: 0 1px 0 rgb(255 239 190 / 95%);
}

.castle-panorama :deep(.castle-tower-label__meta) {
  color: #744314;
  font-size: 9px;
  font-weight: 900;
}

</style>
