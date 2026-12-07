/** Shared orbit camera controller tests. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { getRootTimeline, revertAll, tickDriver } from '@/motion/animeDriver'
import {
  CameraController,
  DEFAULT_PANORAMA,
  DEFAULT_TOWER,
  createPanoramaCamera,
  createTowerCamera,
  frameCastle,
} from '../OrbitCameraController'

/** Build a minimal TouchEvent; happy-dom lacks a Touch constructor. */
function touchEvent(
  type: string,
  touches: Array<{ clientX: number; clientY: number }>,
): TouchEvent {
  const event = new Event(type, { cancelable: true, bubbles: true })
  Object.defineProperty(event, 'touches', { value: touches })
  Object.defineProperty(event, 'changedTouches', { value: touches })
  return event as TouchEvent
}

afterEach(() => {
  revertAll()
  vi.useRealTimers()
})

describe('OrbitCameraController', () => {
  it('reports transition state while animating and clears it on completion', async () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    vi.useFakeTimers()

    expect(controller.isTransitioning()).toBe(false)
    const first = controller.animateState(12, 0, 1, new Vector3(0, 0, 0), 20)
    expect(controller.isTransitioning()).toBe(true)
    void controller.animateState(8, 0, 1, new Vector3(0, 0, 0), 20)
    expect(controller.isTransitioning()).toBe(true)

    tickDriver(50)
    await vi.advanceTimersByTimeAsync(80)
    await Promise.all([first])
    expect(controller.isTransitioning()).toBe(false)
    expect(controller.getRadius()).toBeCloseTo(8)
  })

  it('animateTo resolves a Promise and writes spherical state', async () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const target = new Vector3(0, 0, 0)
    const position = new Vector3(0, 0, 10)
    vi.useFakeTimers()

    const promise = controller.animateTo(target, position, 20)
    expect(promise).toBeInstanceOf(Promise)

    tickDriver(20)
    await vi.advanceTimersByTimeAsync(70)
    await promise

    expect(controller.getRadius()).toBeCloseTo(10)
    expect(controller.getTarget().x).toBeCloseTo(0)
    expect(controller.getTarget().y).toBeCloseTo(0)
    expect(controller.getTarget().z).toBeCloseTo(0)
    expect(controller.getPosition().z).toBeCloseTo(10)
    // No wall-clock write: the timeout alone cannot move the camera.
    void controller.animateTo(new Vector3(0, 0, 0), new Vector3(0, 0, 4), 20)
    await vi.advanceTimersByTimeAsync(70)
    expect(controller.getRadius()).toBe(10)
  })

  it('animateTo uses a child timeline driven by the root clock', async () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    vi.useFakeTimers()

    const promise = controller.animateTo(new Vector3(0, 0, 0), new Vector3(0, 0, 10), 40)
    const root = getRootTimeline()
    expect(root).not.toBeNull()
    expect(vi.getTimerCount()).toBe(1)
    expect(controller.getRadius()).toBe(DEFAULT_PANORAMA.radius)

    tickDriver(20)
    const halfway = controller.getRadius()
    expect(halfway).toBeGreaterThan(10)
    expect(halfway).toBeLessThan(DEFAULT_PANORAMA.radius)
    expect(controller.getPosition().distanceTo(controller.getTarget())).toBeCloseTo(halfway)

    await vi.advanceTimersByTimeAsync(90)
    expect(controller.getRadius()).toBeCloseTo(halfway)
    tickDriver(40)
    expect(controller.getRadius()).toBeCloseTo(10)
    await promise
  })

  it('pinch zoom changes radius without changing theta/phi', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera, undefined, {
      pinchZoom: true,
    })
    const element = document.createElement('div')
    controller.enable(element)

    const before = controller.getStateSnapshot()
    const startRadius = before.radius

    element.dispatchEvent(
      touchEvent('touchstart', [
        { clientX: 90, clientY: 0 },
        { clientX: 110, clientY: 0 },
      ]),
    )
    element.dispatchEvent(
      touchEvent('touchmove', [
        { clientX: 80, clientY: 0 },
        { clientX: 120, clientY: 0 },
      ]),
    )

    const after = controller.getStateSnapshot()
    expect(after.radius).toBeCloseTo(startRadius * (20 / 40))
    expect(after.theta).toBeCloseTo(before.theta)
    expect(after.phi).toBeCloseTo(before.phi)
    expect(controller.getPosition().distanceTo(controller.getTarget())).toBeCloseTo(after.radius)

    controller.dispose(element)
  })

  it('pan moves the target and keeps the camera radius', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const before = controller.getTarget()
    const radius = controller.getRadius()

    controller.pan(10, -5)
    const after = controller.getTarget()
    expect(after.equals(before)).toBe(false)
    expect(controller.getPosition().distanceTo(after)).toBeCloseTo(radius)
    expect(Math.abs(after.x)).toBeLessThanOrEqual(40)
    expect(Math.abs(after.y)).toBeLessThanOrEqual(40)
    expect(Math.abs(after.z)).toBeLessThanOrEqual(40)

    controller.pan(10000, 10000)
    const clamped = controller.getTarget()
    expect(Math.abs(clamped.x)).toBeLessThanOrEqual(40)
    expect(Math.abs(clamped.y)).toBeLessThanOrEqual(40)
    expect(Math.abs(clamped.z)).toBeLessThanOrEqual(40)
    controller.dispose()
  })

  it('right/middle mouse drag pans and left drag still orbits', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const element = document.createElement('div')
    controller.enable(element)
    const before = controller.getStateSnapshot()

    element.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 100, clientY: 100 }))
    element.dispatchEvent(new MouseEvent('mousemove', { clientX: 120, clientY: 90 }))
    element.dispatchEvent(new MouseEvent('mouseup', { button: 2 }))
    expect(controller.getTarget().equals(before.target)).toBe(false)
    expect(controller.getStateSnapshot().theta).toBeCloseTo(before.theta)

    const afterPan = controller.getStateSnapshot()
    element.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 100 }))
    element.dispatchEvent(new MouseEvent('mousemove', { clientX: 120, clientY: 90 }))
    element.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))
    expect(controller.getStateSnapshot().theta).not.toBeCloseTo(afterPan.theta)

    controller.dispose(element)
  })

  it('three-finger drag pans', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const element = document.createElement('div')
    controller.enable(element)
    const before = controller.getTarget()

    element.dispatchEvent(
      touchEvent('touchstart', [
        { clientX: 90, clientY: 100 },
        { clientX: 100, clientY: 100 },
        { clientX: 110, clientY: 100 },
      ]),
    )
    element.dispatchEvent(
      touchEvent('touchmove', [
        { clientX: 110, clientY: 110 },
        { clientX: 120, clientY: 110 },
        { clientX: 130, clientY: 110 },
      ]),
    )
    expect(controller.getTarget().equals(before)).toBe(false)
    controller.dispose(element)
  })

  it('dispose removes listeners, stops rotation, and reverts transition timeline', async () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const element = document.createElement('div')
    controller.enable(element)

    const beforeRotation = controller.getStateSnapshot()
    element.dispatchEvent(touchEvent('touchstart', [{ clientX: 100, clientY: 100 }]))
    element.dispatchEvent(touchEvent('touchmove', [{ clientX: 140, clientY: 100 }]))
    expect(controller.getStateSnapshot().theta).not.toBeCloseTo(beforeRotation.theta)

    const promise = controller.animateTo(new Vector3(0, 0, 0), new Vector3(0, 0, 6), 30)
    const root = getRootTimeline()
    expect(root).not.toBeNull()
    const radiusBeforeDispose = controller.getRadius()
    tickDriver(10)
    const radiusAfterTick = controller.getRadius()
    expect(radiusAfterTick).toBeLessThan(radiusBeforeDispose)

    controller.dispose(element)
    tickDriver(100)
    expect(controller.getRadius()).toBeCloseTo(radiusAfterTick)

    // A completed transition is detached from the shared root by its
    // completion callback, so a later animateTo starts from a clean root.
    const next = controller.animateTo(new Vector3(0, 0, 0), new Vector3(0, 0, 5), 20)
    tickDriver(120)
    expect(controller.getRadius()).toBeCloseTo(5)
    controller.dispose(element)
    await next

    // Restore the pre-dispose state so the final assertion checks that the
    // reverted transition does not drift after further root ticks.
    const restored = controller.animateTo(
      new Vector3(0, 2, 0),
      new Vector3(0, 2, radiusBeforeDispose),
      20,
    )
    tickDriver(140)
    expect(controller.getRadius()).toBeCloseTo(radiusBeforeDispose)
    controller.dispose(element)
    await restored

    const afterDispose = controller.getStateSnapshot()
    element.dispatchEvent(touchEvent('touchstart', [{ clientX: 100, clientY: 100 }]))
    element.dispatchEvent(touchEvent('touchmove', [{ clientX: 300, clientY: 300 }]))
    expect(controller.getStateSnapshot().theta).toBeCloseTo(afterDispose.theta)
    expect(controller.getStateSnapshot().phi).toBeCloseTo(afterDispose.phi)

    tickDriver(100)
    await promise
    expect(controller.getRadius()).toBeCloseTo(radiusBeforeDispose)
  })

  it('instant mode positions the camera immediately and resolves without a timeline', async () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera, undefined, {
      instant: true,
    })
    const target = new Vector3(1, 2, 3)
    const position = new Vector3(1, 2, 13)

    const promise = controller.animateTo(target, position, 800)
    expect(promise).toBeInstanceOf(Promise)
    await promise

    expect(getRootTimeline()).toBeNull()
    expect(controller.getRadius()).toBeCloseTo(10)
    expect(controller.getTarget().equals(target)).toBe(true)
    expect(controller.getPosition().distanceTo(position)).toBeLessThan(1e-6)

    await controller.transitionToPanorama()
    expect(getRootTimeline()).toBeNull()
    expect(controller.getRadius()).toBeCloseTo(DEFAULT_PANORAMA.radius)
    expect(controller.getTarget().equals(DEFAULT_PANORAMA.target)).toBe(true)
  })

  it('setPinchZoom toggles pinch handling without affecting rotation', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera)
    const element = document.createElement('div')
    controller.enable(element)
    controller.setPinchZoom(true)

    const before = controller.getStateSnapshot()
    element.dispatchEvent(
      touchEvent('touchstart', [
        { clientX: 90, clientY: 0 },
        { clientX: 110, clientY: 0 },
      ]),
    )
    element.dispatchEvent(
      touchEvent('touchmove', [
        { clientX: 80, clientY: 0 },
        { clientX: 120, clientY: 0 },
      ]),
    )
    expect(controller.getRadius()).toBeCloseTo(before.radius / 2)

    controller.setPinchZoom(false)
    const radius = controller.getRadius()
    element.dispatchEvent(
      touchEvent('touchstart', [
        { clientX: 90, clientY: 0 },
        { clientX: 110, clientY: 0 },
      ]),
    )
    element.dispatchEvent(
      touchEvent('touchmove', [
        { clientX: 80, clientY: 0 },
        { clientX: 120, clientY: 0 },
      ]),
    )
    expect(controller.getRadius()).toBe(radius)

    controller.dispose(element)
  })

  it('keeps castle defaults, export factories, and framing behavior', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)

    expect(DEFAULT_PANORAMA.radius).toBe(20)
    expect(DEFAULT_PANORAMA.phi).toBeCloseTo(Math.PI / 3)
    expect(DEFAULT_PANORAMA.target.equals(new Vector3(0, 2, 0))).toBe(true)
    expect(DEFAULT_TOWER.radius).toBe(8)
    expect(DEFAULT_TOWER.phi).toBeCloseTo(Math.PI / 2.5)
    expect(DEFAULT_TOWER.target.equals(new Vector3(0, 3, 0))).toBe(true)

    const panorama = createPanoramaCamera(camera)
    expect(panorama.getRadius()).toBe(20)
    const tower = createTowerCamera(camera)
    expect(tower.getRadius()).toBe(8)

    const framed = frameCastle(new PerspectiveCamera(60, 1, 0.1, 100), {
      center: new Vector3(1, 2, 3),
      size: new Vector3(2, 4, 0),
    })
    expect(framed.getRadius()).toBeGreaterThanOrEqual(12)
    expect(framed.getTarget().x).toBeCloseTo(1)
    expect(framed.getTarget().z).toBeCloseTo(3)
    expect(framed.getTarget().y).toBeLessThan(2)

    const tiny = frameCastle(new PerspectiveCamera(60, 1, 0.1, 100), {
      center: new Vector3(0, 0, 0),
      size: new Vector3(0, 0, 0),
    })
    expect(tiny.getRadius()).toBeGreaterThanOrEqual(12)
  })

  it('restores the framed town view after a tower focus', async () => {
    const camera = new PerspectiveCamera(55, 1, 0.1, 200)
    const framed = frameCastle(camera, {
      center: new Vector3(1, 2, 3),
      size: new Vector3(20, 6, 20),
    })
    const radius = framed.getRadius()
    const theta = framed.getStateSnapshot().theta
    await framed.transitionToTower(new Vector3(1, 0, 3), 4)
    await framed.transitionToPanorama()
        expect(framed.getRadius()).toBeCloseTo(radius, 4)
    expect(framed.getStateSnapshot().theta).toBeCloseTo(theta, 4)
    expect(framed.getTarget().x).toBeCloseTo(1)
    framed.dispose()
  })

  it('clamps phi and pinch radius to their supported ranges', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const controller = new CameraController(camera, undefined, {
      pinchZoom: true,
    })
    const element = document.createElement('div')
    controller.enable(element)

    const ctrl = controller as unknown as {
      rotate: (dx: number, dy: number) => void
    }
    ctrl.rotate(0, -10000)
    expect(controller.getStateSnapshot().phi).toBeCloseTo(Math.PI - 0.1)
    ctrl.rotate(0, 20000)
    expect(controller.getStateSnapshot().phi).toBeCloseTo(0.1)

    element.dispatchEvent(
      touchEvent('touchstart', [
        { clientX: 90, clientY: 0 },
        { clientX: 110, clientY: 0 },
      ]),
    )
    element.dispatchEvent(
      touchEvent('touchmove', [
        { clientX: 99.9, clientY: 0 },
        { clientX: 100.1, clientY: 0 },
      ]),
    )
    expect(controller.getRadius()).toBe(130)

    controller.dispose(element)
  })
})


describe('tower focus framing', () => {
  it('keeps a safe distance and a gentle pitch when framing a tower', async () => {
    const camera = new PerspectiveCamera(46, 1.5, 0.1, 240)
    const controller = new CameraController(camera)
    await controller.transitionToTower(new Vector3(2, 0, 3), 4)
    const state = controller.getStateSnapshot()
    expect(state.radius).toBeGreaterThanOrEqual(10)
    expect(state.phi).toBeLessThan(Math.PI / 2.4)
    expect(state.phi).toBeGreaterThan(Math.PI / 4)
    expect(state.target.y).toBeGreaterThan(0)
    controller.dispose()
  })
})
