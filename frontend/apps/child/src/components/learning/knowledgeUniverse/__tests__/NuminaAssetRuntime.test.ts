import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import {
  NuminaAssetAnimator,
  NuminaAssetLibrary,
  numinaAssetUrl,
  prepareNuminaAssets,
} from '../NuminaAssetRuntime'

const loaderMocks = vi.hoisted(() => ({ loadAsync: vi.fn() }))

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    loadAsync(url: string) {
      return loaderMocks.loadAsync(url)
    }
  },
}))

function templateScene(): Group {
  const root = new Group()
  const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial())
  root.add(mesh)
  return root
}

beforeEach(() => {
  loaderMocks.loadAsync.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('numinaAssetUrl', () => {
  it('resolves public asset paths under the configured Vite base', () => {
    expect(numinaAssetUrl('models/floating-island.glb')).toBe(
      `${import.meta.env.BASE_URL.replace(/\/$/, '')}/assets/3d/numina/models/floating-island.glb`,
    )
  })
})

describe('NuminaAssetAnimator', () => {
  it('does not change castShadow when registering an animation', () => {
    const animator = new NuminaAssetAnimator(true)
    const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial())
    mesh.castShadow = false
    mesh.receiveShadow = false
    const root = new Group()
    root.add(mesh)

    animator.register(root, 'float')

    expect(mesh.castShadow).toBe(false)
    expect(mesh.receiveShadow).toBe(false)
  })

  it('does not change transforms when reduced motion is preferred', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList)
    const animator = new NuminaAssetAnimator()
    const root = new Group()
    root.position.y = 1
    animator.register(root, 'float')

    animator.update(0.016)

    expect(root.position.y).toBe(1)
    expect(root.rotation.y).toBe(0)
    expect(root.rotation.z).toBe(0)
    expect(root.scale.x).toBe(1)
  })

  it('clears registrations on dispose so later updates are inert', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList)
    const animator = new NuminaAssetAnimator()
    const root = new Group()
    animator.register(root, 'float')

    animator.update(0.016)
    const moved = root.position.y
    animator.dispose()
    animator.update(0.016)

    expect(root.position.y).toBe(moved)
  })
  it('unregisters a subtree so rebuilds leave no stale animation callbacks', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList)
    const animator = new NuminaAssetAnimator()
    const root = new Group()
    animator.register(root, 'float')

    animator.update(0.016)
    const moved = root.position.y
    animator.unregister(root)
    animator.update(0.016)

    expect(root.position.y).toBe(moved)
  })
})

describe('NuminaAssetLibrary', () => {
  it('returns independent group and material instances for repeated loads', async () => {
    loaderMocks.loadAsync.mockResolvedValue({ scene: templateScene() })
    const library = new NuminaAssetLibrary()
    const url = numinaAssetUrl('models/floating-island.glb')

    const first = await library.load(url)
    const second = await library.load(url)

    expect(loaderMocks.loadAsync).toHaveBeenCalledTimes(1)
    expect(first).not.toBe(second)
    const firstMesh = first.children.find((child): child is Mesh => (child as Mesh).isMesh)
    const secondMesh = second.children.find((child): child is Mesh => (child as Mesh).isMesh)
    expect(firstMesh).toBeDefined()
    expect(secondMesh).toBeDefined()
    expect(firstMesh?.material).not.toBe(secondMesh?.material)
    expect((firstMesh?.material as MeshStandardMaterial).isMaterial).toBe(true)
    library.clear()
  })

  it('evicts a failed load so a later retry reaches the loader again', async () => {
    loaderMocks.loadAsync
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ scene: templateScene() })
    const library = new NuminaAssetLibrary()
    const url = numinaAssetUrl('models/balance-scale.glb')

    await expect(library.load(url)).rejects.toThrow('network')
    await expect(library.load(url)).resolves.toBeInstanceOf(Group)

    expect(loaderMocks.loadAsync).toHaveBeenCalledTimes(2)
    library.clear()
  })
})

describe('prepareNuminaAssets', () => {
  it('disposes only its cloned instances and leaves the cached template intact', async () => {
    const template = templateScene()
    const templateMaterial = (template.children[0] as Mesh).material as MeshStandardMaterial
    loaderMocks.loadAsync.mockResolvedValue({ scene: template })
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList)

    const assets = await prepareNuminaAssets(['island'])
    const instance = assets.get('island')
    expect(instance).toBeInstanceOf(Group)
    expect((instance?.children[0] as Mesh).material).not.toBe(templateMaterial)
    let disposed = 0
    ;((instance?.children[0] as Mesh).material as MeshStandardMaterial).addEventListener('dispose', () => {
      disposed += 1
    })

    assets.dispose()

    expect(disposed).toBe(1)
    expect(templateMaterial.isMaterial).toBe(true)
    expect(assets.get('island')).toBeNull()
  })

  it('tolerates one missing asset and keeps the other placements', async () => {
    loaderMocks.loadAsync
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValueOnce({ scene: templateScene() })

    const assets = await prepareNuminaAssets(['portal', 'book'])

    expect(assets.get('portal')).toBeNull()
    expect(assets.get('book')).toBeInstanceOf(Group)
    assets.dispose()
  })
})
