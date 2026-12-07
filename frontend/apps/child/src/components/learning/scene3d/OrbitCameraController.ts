/**
 * Shared orbit camera controller with castle-compatible transitions.
 *
 * Provides orbit controls (touch/mouse rotate + optional pinch zoom) and
 * smooth camera transitions between predefined views using anime.js timelines.
 *
 * Single-clock rule: transitions use createChildTimeline() from animeDriver.
 */
import { PerspectiveCamera, Vector3 } from 'three'
import { createChildTimeline, getRootTimeline } from '@/motion/animeDriver'
import type { Timeline } from 'animejs'


/** Orbit camera state. */
export interface OrbitState {
  /** Spherical coordinates: radius from target. */
  radius: number
  /** Horizontal angle (radians). */
  theta: number
  /** Vertical angle (radians), clamped to avoid flipping. */
  phi: number
  /** Target point the camera orbits around. */
  target: Vector3
}

/** Optional behaviour switches for the shared controller. */
export interface OrbitCameraOptions {
  /** Write transition endpoints immediately (reduced-motion path). */
  instant?: boolean
  /** Handle two-finger pinch gestures by scaling the orbit radius. */
  pinchZoom?: boolean
  /** Handle the mouse wheel by scaling the orbit radius. */
  wheelZoom?: boolean
  /**
   * Fired once the user performs any manual gesture (drag, pinch, pan,
   * wheel). The host uses this to switch out of auto-fit mode.
   */
  onUserInteract?: () => void
}

/** Default panorama camera position. */
export const DEFAULT_PANORAMA: OrbitState = {
  radius: 20,
  theta: 0,
  phi: Math.PI / 3, // 60 degrees from top
  target: new Vector3(0, 2, 0),
}

/** Default tower close-up position. */
export const DEFAULT_TOWER: OrbitState = {
  radius: 8,
  theta: 0,
  phi: Math.PI / 2.5,
  target: new Vector3(0, 3, 0),
}

/** Clamp phi to prevent camera flipping. */
const MIN_PHI = 0.1
const MAX_PHI = Math.PI - 0.1

/** Breathing room added around the castle bounds when framing. */
const FRAME_MARGIN = 1.35

/** Pinch zoom distance bounds. */
const MIN_RADIUS = 5
const MAX_RADIUS = 130

/** Bounded target coordinates for mouse/three-finger pan. */
const MAX_PAN_OFFSET = 40
export class CameraController {
  private camera: PerspectiveCamera
  private state: OrbitState
  private readonly instant: boolean
  private pinchZoom: boolean
  private wheelZoom: boolean
  private onUserInteract: (() => void) | null
  private isDragging = false
  private previousMouse = { x: 0, y: 0 }
  private previousPinchDistance = 0
  private previousPinchCenter: { x: number; y: number } | null = null
  private panning = false
  private previousThreeFinger = { x: 0, y: 0 }
  private transitionTimeline: Timeline | null = null
  private enabled = false
  private panoramaState: OrbitState = { ...DEFAULT_PANORAMA, target: DEFAULT_PANORAMA.target.clone() }

  /** Remove a timeline from the shared root after it has been reverted. */
  private releaseTimeline(timeline: Timeline): void {
    timeline.revert()
    getRootTimeline()?.remove(timeline, 'currentTime')
    if (this.transitionTimeline === timeline) this.transitionTimeline = null
  }

  constructor(
    camera: PerspectiveCamera,
    initialState: OrbitState = DEFAULT_PANORAMA,
    options: OrbitCameraOptions = {},
  ) {
    this.camera = camera
    this.state = { ...initialState, target: initialState.target.clone() }
    this.instant = options.instant ?? false
    this.pinchZoom = options.pinchZoom ?? false
    this.wheelZoom = options.wheelZoom ?? false
    this.onUserInteract = options.onUserInteract ?? null
    this.updateCameraFromState()
  }

  /** Enable touch/mouse orbit controls on a DOM element. */
  enable(domElement: HTMLElement): void {
    if (this.enabled) return
    this.enabled = true

    domElement.addEventListener('mousedown', this.onPointerDown)
    domElement.addEventListener('mousemove', this.onPointerMove)
    domElement.addEventListener('mouseup', this.onPointerUp)
    domElement.addEventListener('contextmenu', this.onContextMenu)
    domElement.addEventListener('mouseleave', this.onPointerUp)
    domElement.addEventListener('touchstart', this.onTouchStart, {
      passive: false,
    })
    domElement.addEventListener('touchmove', this.onTouchMove, {
      passive: false,
    })
    domElement.addEventListener('touchend', this.onPointerUp)
    domElement.addEventListener('touchcancel', this.onPointerUp)
  }

  /** Disable orbit controls. */
  disable(): void {
    this.enabled = false
    // Event listeners are cleaned up on dispose
  }

  /** Enable or disable two-finger pinch zoom. */
  setPinchZoom(enabled: boolean): void {
    this.pinchZoom = enabled
    if (!enabled) this.previousPinchDistance = 0
  }

  /** Release all resources. */
  dispose(domElement?: HTMLElement): void {
    this.disable()
    if (domElement) {
      domElement.removeEventListener('mousedown', this.onPointerDown)
      domElement.removeEventListener('mousemove', this.onPointerMove)
      domElement.removeEventListener('mouseup', this.onPointerUp)
      domElement.removeEventListener('contextmenu', this.onContextMenu)
      domElement.removeEventListener('mouseleave', this.onPointerUp)
      domElement.removeEventListener('touchstart', this.onTouchStart)
      domElement.removeEventListener('touchmove', this.onTouchMove)
      domElement.removeEventListener('touchend', this.onPointerUp)
      domElement.removeEventListener('touchcancel', this.onPointerUp)
    }
    this.previousPinchDistance = 0
    if (this.transitionTimeline) this.releaseTimeline(this.transitionTimeline)
  }

  /** Smoothly animate an orbit state. Unlike animateTo this keeps theta. */
  animateState(
    radius: number,
    theta: number,
    phi: number,
    target: Vector3,
    duration: number = 800,
  ): Promise<void> {
    if (this.instant) {
      this.writeState(radius, theta, phi, target)
      return Promise.resolve()
    }

    if (this.transitionTimeline) this.releaseTimeline(this.transitionTimeline)

    return new Promise<void>((resolve) => {
      const timeline = createChildTimeline()
      this.transitionTimeline = timeline
      const animState = {
        radius: this.state.radius,
        theta: this.state.theta,
        phi: this.state.phi,
        targetX: this.state.target.x,
        targetY: this.state.target.y,
        targetZ: this.state.target.z,
      }
      timeline.add(
        animState,
        {
          radius,
          theta,
          phi,
          targetX: target.x,
          targetY: target.y,
          targetZ: target.z,
          duration,
          ease: 'inOutCubic',
          onUpdate: () => {
            this.writeState(animState.radius, animState.theta, animState.phi, {
              x: animState.targetX,
              y: animState.targetY,
              z: animState.targetZ,
            })
          },
        },
        0,
      )
      timeline.add({}, { duration: 0 }, duration)
      getRootTimeline()?.sync(timeline, 0)
      void timeline.then(() => {
        if (this.transitionTimeline === timeline) this.releaseTimeline(timeline)
      })
      setTimeout(() => resolve(), duration + 50)
    })
  }

  /** Smoothly animate camera to a new position. */
  animateTo(target: Vector3, position: Vector3, duration: number = 800): Promise<void> {
    // Cancel any ongoing transition. A completed transition may already be
    // detached while its Promise timeout is still pending.
    if (this.transitionTimeline) this.releaseTimeline(this.transitionTimeline)

    // Calculate spherical coords from target + position
    const offset = position.clone().sub(target)
    const radius = offset.length()
    const theta = Math.atan2(offset.x, offset.z)
    const phi = Math.acos(Math.max(-1, Math.min(1, offset.y / radius)))

    if (this.instant) {
      this.writeState(radius, theta, phi, target)
      return Promise.resolve()
    }

    return new Promise<void>((resolve) => {
      const timeline = createChildTimeline()
      this.transitionTimeline = timeline

      // Animate state properties
      const animState = {
        radius: this.state.radius,
        theta: this.state.theta,
        phi: this.state.phi,
        targetX: this.state.target.x,
        targetY: this.state.target.y,
        targetZ: this.state.target.z,
      }

      timeline.add(
        animState,
        {
          radius,
          theta,
          phi,
          targetX: target.x,
          targetY: target.y,
          targetZ: target.z,
          duration,
          ease: 'inOutCubic',
          onUpdate: () => {
            this.writeState(animState.radius, animState.theta, animState.phi, {
              x: animState.targetX,
              y: animState.targetY,
              z: animState.targetZ,
            })
          },
        },
        0,
      )

      // Resolve when animation completes
      timeline.add({}, { duration: 0 }, duration)
      // Re-sync after adding the tweens so the shared root sees the real
      // timeline duration; both the sync and the ticks stay on the render loop.
      getRootTimeline()?.sync(timeline, 0)
      // Resolve after duration + 50ms, as in the original castle controller.
      // State writes come only from onUpdate while the render loop ticks.
      // The completion callback detaches this timeline from the shared root
      // once the render loop has actually finished it.
      void timeline.then(() => {
        if (this.transitionTimeline === timeline) this.releaseTimeline(timeline)
      })
      setTimeout(() => resolve(), duration + 50)
    })
  }

  /** Transition to panorama view. */
  async transitionToPanorama(): Promise<void> {
    const pos = this.getPositionFromState(this.panoramaState)
    await this.animateTo(this.panoramaState.target, pos, 800)
  }

  /** Remember the overview state so returning from a close-up restores it. */
  setPanoramaState(state: OrbitState): void {
    this.panoramaState = { ...state, target: state.target.clone() }
  }

  /** Transition to tower view (close-up framing the whole tower height). */
  async transitionToTower(towerCenter: Vector3, towerHeight: number): Promise<void> {
    // Landmark focus shows the whole building with some neighbourhood, not
    // a wall-sized close-up. The old framing used the bounding-box height
    // directly, so decorative props could put the camera almost inside the
    // facade and the wide angle stretched the architecture.
    const height = Math.max(2, towerHeight)
    const vFov = (this.camera.fov * Math.PI) / 180
    const fitRadius = (height * 0.7) / Math.tan(vFov / 2)
    const radius = Math.max(fitRadius, 12)

    // phi is measured from +Y. Roughly 30 degrees above the horizon keeps
    // the facade readable while preserving the model's silhouette.
    const theta = this.state.theta
    const phi = Math.PI * 0.36
    const target = new Vector3(towerCenter.x, height * 0.42, towerCenter.z)
    await this.animateState(radius, theta, phi, target, 800)
  }

  /** Translate the orbit target along the camera right/up plane, bounded. */
  pan(dx: number, dy: number): void {
    const { radius, theta, phi } = this.state
    const step = 1 / radius
    const right = new Vector3(Math.cos(theta), 0, -Math.sin(theta))
    const up = new Vector3(
      -Math.sin(theta) * Math.cos(phi),
      Math.sin(phi),
      -Math.cos(theta) * Math.cos(phi),
    )
    const delta = right.multiplyScalar(-dx * step).add(up.multiplyScalar(dy * step))
    const clamp = (value: number): number =>
      Math.max(-MAX_PAN_OFFSET, Math.min(MAX_PAN_OFFSET, value))
    const target = this.state.target
    this.writeState(radius, theta, phi, {
      x: clamp(target.x + delta.x),
      y: clamp(target.y + delta.y),
      z: clamp(target.z + delta.z),
    })
  }

  /**
   * Scale the orbit radius by `factor`, clamped to the supported range.
   * When a screen anchor point is supplied, the world point under it stays
   * roughly anchored while zooming, so the subject does not slide away.
   */
  zoomBy(factor: number): void {
    const nextRadius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, this.state.radius / factor))
    if (nextRadius === this.state.radius) return
    this.state.radius = nextRadius
    this.updateCameraFromState()
    this.requestUserInteract()
  }

  /** Current radius bounds, so hosts can show a relative zoom level. */
  getZoomRange(): { min: number; max: number } {
    return { min: MIN_RADIUS, max: MAX_RADIUS }
  }

  /** Notify the host that the user took manual control of the camera. */
  requestUserInteract(): void {
    this.onUserInteract?.()
  }

  /** Get current camera position. */
  getPosition(): Vector3 {
    return this.camera.position.clone()
  }

  /** Get current target. */
  getTarget(): Vector3 {
    return this.state.target.clone()
  }

  /** Get current distance from the orbit target. */
  getRadius(): number {
    return this.state.radius
  }

  /** Get a copy of the current spherical state. */
  getStateSnapshot(): OrbitState {
    return {
      radius: this.state.radius,
      theta: this.state.theta,
      phi: this.state.phi,
      target: this.state.target.clone(),
    }
  }

  /** Whether a camera transition is currently driving the shared clock. */
  isTransitioning(): boolean {
    return this.transitionTimeline !== null
  }

  // --- Private methods ---

  private writeState(
    radius: number,
    theta: number,
    phi: number,
    target: { x: number; y: number; z: number },
  ): void {
    this.state.radius = radius
    this.state.theta = theta
    this.state.phi = phi
    this.state.target.set(target.x, target.y, target.z)
    this.updateCameraFromState()
  }

  private updateCameraFromState(): void {
    const { radius, theta, phi, target } = this.state
    const x = radius * Math.sin(phi) * Math.sin(theta)
    const y = radius * Math.cos(phi)
    const z = radius * Math.sin(phi) * Math.cos(theta)
    this.camera.position.set(target.x + x, target.y + y, target.z + z)
    this.camera.lookAt(target)
  }

  private getPositionFromState(state: OrbitState): Vector3 {
    const { radius, theta, phi, target } = state
    const x = radius * Math.sin(phi) * Math.sin(theta)
    const y = radius * Math.cos(phi)
    const z = radius * Math.sin(phi) * Math.cos(theta)
    return new Vector3(target.x + x, target.y + y, target.z + z)
  }

  private pinchCenter(touches: TouchList): { x: number; y: number } | null {
    const first = touches[0]
    const second = touches[1]
    if (!first || !second) return null
    return { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 }
  }

  private pinchDistance(touches: TouchList): number {
    const first = touches[0]
    const second = touches[1]
    if (!first || !second) return 0
    return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
  }

  private onWheel = (e: WheelEvent): void => {
    if (!this.wheelZoom) return
    e.preventDefault()
    this.zoomBy(Math.pow(2, -e.deltaY / 400))
  }

  private onContextMenu = (e: MouseEvent): void => {
    if (e.button === 2) e.preventDefault()
  }

  private onPointerDown = (e: MouseEvent): void => {
    // Right/middle drag pans; the left button keeps the castle orbit behavior.
    this.panning = e.button === 1 || e.button === 2
    this.isDragging = !this.panning
    if (!this.isDragging) return
    this.previousMouse = { x: e.clientX, y: e.clientY }
  }

  private onPointerMove = (e: MouseEvent): void => {
    const dx = e.clientX - this.previousMouse.x
    const dy = e.clientY - this.previousMouse.y
    if (Math.hypot(dx, dy) > 2) this.requestUserInteract()
    if (this.panning) this.pan(dx, dy)
    else if (this.isDragging) this.rotate(dx, dy)
    else return
    this.previousMouse = { x: e.clientX, y: e.clientY }
  }

  private onPointerUp = (): void => {
    this.isDragging = false
    this.panning = false
    this.previousPinchDistance = 0
    this.previousPinchCenter = null
  }

  private onTouchStart = (e: TouchEvent): void => {
    if (e.touches.length === 1) {
      e.preventDefault()
      this.isDragging = true
      this.previousMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    } else if (e.touches.length === 3) {
      e.preventDefault()
      this.isDragging = false
      this.panning = true
      this.previousThreeFinger = {
        x: (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3,
        y: (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3,
      }
    } else if (this.pinchZoom && e.touches.length === 2) {
      e.preventDefault()
      this.isDragging = false
      this.previousPinchDistance = this.pinchDistance(e.touches)
      this.previousPinchCenter = this.pinchCenter(e.touches)
    }
  }

  private onTouchMove = (e: TouchEvent): void => {
    if (this.panning && e.touches.length === 3) {
      e.preventDefault()
      const center = {
        x: (e.touches[0].clientX + e.touches[1].clientX + e.touches[2].clientX) / 3,
        y: (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3,
      }
      this.pan(center.x - this.previousThreeFinger.x, center.y - this.previousThreeFinger.y)
      this.previousThreeFinger = center
      return
    }
    if (this.pinchZoom && e.touches.length === 2 && this.previousPinchDistance > 0) {
      e.preventDefault()
      const distance = this.pinchDistance(e.touches)
      const center = this.pinchCenter(e.touches)
      if (distance > 0 && center) {
        // The pinch scales the radius around the gesture centre; a moving
        // centre pans the map with both fingers.
        const factor = distance / this.previousPinchDistance
        const nextRadius = Math.max(
          MIN_RADIUS,
          Math.min(MAX_RADIUS, this.state.radius / factor),
        )
        const prev = this.previousPinchCenter ?? center
        if (center.x !== prev.x || center.y !== prev.y) {
          this.pan(prev.x - center.x, prev.y - center.y)
          this.requestUserInteract()
        }
        if (nextRadius !== this.state.radius) {
          this.state.radius = nextRadius
          this.updateCameraFromState()
          this.requestUserInteract()
        }
        this.previousPinchDistance = distance
        this.previousPinchCenter = center
      }
      return
    }
    if (!this.isDragging || e.touches.length !== 1) return
    e.preventDefault()
    const dx = e.touches[0].clientX - this.previousMouse.x
    const dy = e.touches[0].clientY - this.previousMouse.y
    if (Math.hypot(dx, dy) > 2) this.requestUserInteract()
    this.rotate(dx, dy)
    this.previousMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }

  private rotate(dx: number, dy: number): void {
    const sensitivity = 0.005
    this.state.theta -= dx * sensitivity
    this.state.phi = Math.max(MIN_PHI, Math.min(MAX_PHI, this.state.phi - dy * sensitivity))
    this.updateCameraFromState()
  }
}

/** Create a CameraController with default panorama settings. */
export function createPanoramaCamera(camera: PerspectiveCamera): CameraController {
  return new CameraController(camera, DEFAULT_PANORAMA)
}

/** Create a CameraController with default tower close-up settings. */
export function createTowerCamera(camera: PerspectiveCamera): CameraController {
  return new CameraController(camera, DEFAULT_TOWER)
}

/** Frame a wide low-poly town from a gentle overhead angle. */
export function frameCastle(
  camera: PerspectiveCamera,
  bounds: { center: Vector3; size: Vector3 },
): CameraController {
  const halfHeight = (bounds.size.y / 2) * FRAME_MARGIN
  const halfWidth = (Math.max(bounds.size.x, bounds.size.z) / 2) * FRAME_MARGIN
  const vFov = (camera.fov * Math.PI) / 180
  const radiusForHeight = halfHeight / Math.tan(vFov / 2)
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect)
  const radiusForWidth = halfWidth / Math.tan(hFov / 2)
  const radius = Math.max(radiusForHeight, radiusForWidth, 18)

  const state: OrbitState = {
    radius,
    theta: 0.12,
    phi: Math.PI / 4.2,
    target: new Vector3(bounds.center.x, bounds.center.y * 0.35, bounds.center.z),
  }
  const controller = new CameraController(camera, state)
  controller.setPanoramaState(state)
  return controller
}
