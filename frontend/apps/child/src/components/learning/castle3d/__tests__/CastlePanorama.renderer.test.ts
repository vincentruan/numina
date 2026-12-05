/**
 * CastlePanorama renderer-backend tests.
 *
 * These tests inject a renderer constructor through the dev-only hook so the
 * assertions cover the two WebGPURenderer backend outcomes without requiring
 * a real GPU (or a WebGL2 context) in happy-dom.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'

const apiMocks = vi.hoisted(() => ({
  fetchCastle: vi.fn(),
}))

const sceneMocks = vi.hoisted(() => ({
  buildCastleScene: vi.fn(() => ({ root: { traverse() {}, clear() {} } })),
  disposeScene: vi.fn(),
  getSubjectBounds: vi.fn(() => ({ min: { x: 0, z: 0 }, max: { x: 1, z: 1 } })),
  castleWindUniform: { value: 0 },
}))

vi.mock('@/api/learning', () => apiMocks)
vi.mock('@/components/learning/castle3d/CastleModelAssets', () => ({
  loadCastleModels: vi.fn(async () => ({ glbs: new Map(), dispose() {} })),
  applyCastleMaterialFinish: vi.fn(),
  subjectModel: vi.fn(() => null),
}))
vi.mock('./CastleSceneBuilder', () => sceneMocks)
vi.mock('@/physics/rapierWorld', () => ({
  initRapier: vi.fn(async () => undefined),
  stepPhysics: vi.fn(),
}))

vi.mock('three/webgpu', () => {
  class RenderPipeline {
    dispose() {}
  }
  return {
    WebGPURenderer: class MockWebGPURenderer {
      static lastInstance: MockWebGPURenderer | null = null
      backend: { isWebGPUBackend: boolean }
      onDeviceLost: (() => void) | null = null
      shadowMap = { enabled: false, type: 0 }
      toneMapping = 0
      toneMappingExposure = 0
      outputColorSpace = ''
      constructor(options: Record<string, unknown>) {
        this.backend = {
          isWebGPUBackend: Boolean(
            (window as unknown as { __castleRendererCtorIsWebGPU?: boolean })
              .__castleRendererCtorIsWebGPU,
          ),
        }
        void options
        MockWebGPURenderer.lastInstance = this
      }
      async init() {}
      setPixelRatio() {}
      setSize() {}
      render() {}
      async dispose() {}
    },
    RenderPipeline,
    PassNode: class {},
  }
})

import CastlePanorama from '../CastlePanorama.vue'

type InjectedWindow = Window & {
  __castleRendererCtor?: unknown
  __castleRendererCtorIsWebGPU?: boolean
  __castleScene?: unknown
}

function makeI18n() {
  return createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })
}

function castle() {
  return {
    towers: [
      {
        subject: 'mathematics',
        mastered_count: 1,
        learning_count: 0,
        review_due_count: 0,
        total_count: 1,
        floors: [],
      },
    ],
    windows: [],
    streak_days: 0,
  }
}

async function mountPanorama(isWebGPU: boolean) {
  const injected = window as InjectedWindow
  const originalCtor = injected.__castleRendererCtor
  const originalFlag = injected.__castleRendererCtorIsWebGPU
  injected.__castleRendererCtorIsWebGPU = isWebGPU
  injected.__castleRendererCtor = (await import('three/webgpu')).WebGPURenderer
  try {
    const wrapper = mount(CastlePanorama, {
      props: { castle: castle() },
      global: { plugins: [makeI18n()] },
    })
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="castle-panorama"]').attributes('data-renderer')).not.toBe(
        'unavailable',
      )
    })
    return wrapper
  } finally {
    if (originalCtor === undefined) delete injected.__castleRendererCtor
    else injected.__castleRendererCtor = originalCtor
    if (originalFlag === undefined) delete injected.__castleRendererCtorIsWebGPU
    else injected.__castleRendererCtorIsWebGPU = originalFlag
  }
}

describe('CastlePanorama renderer backend', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    [true, 'webgpu'],
    [false, 'webgl2'],
  ] as const)('exposes the selected backend (%s → %s)', async (isWebGPU, expected) => {
    const wrapper = await mountPanorama(isWebGPU)

    expect(wrapper.find('[data-test="castle-panorama"]').attributes('data-renderer')).toBe(expected)

    const canvas = wrapper.find('canvas').element
    const dispatchSpy = vi.spyOn(canvas, 'dispatchEvent')
    const { WebGPURenderer } = (await import('three/webgpu')) as unknown as {
      WebGPURenderer: { lastInstance?: { onDeviceLost?: (() => void) | null } }
    }
    WebGPURenderer.lastInstance?.onDeviceLost?.()
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'webglcontextlost' }))

    wrapper.unmount()
  })
})
