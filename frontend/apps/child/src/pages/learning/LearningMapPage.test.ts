/// <reference types="node" />
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import pageSource from './LearningMapPage.vue?raw'
import layoutSource from '../../layouts/ChildLayout.vue?raw'

// vitest runs ESM, so resolve the colocated source paths from this module.
const __dirname = dirname(fileURLToPath(import.meta.url))

// --- Mocks ---

const mockRouterPush = vi.fn()
const mockRouterReplace = vi.fn()
const mockRouterBack = vi.fn()
const mockRoute = { query: {} as Record<string, string>, path: '/learning' }
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace, back: mockRouterBack }),
  useRoute: () => mockRoute,
  // The page imports `atlasRedirectQuery` from `@/router`, which builds a real
  // router at module load. Provide the factory exports so that module loads
  // even though no real router is constructed here (the guards never run).
  createRouter: () => ({ beforeEach: vi.fn(), afterEach: vi.fn() }),
  createWebHistory: () => ({}),
}))

vi.mock('@/api/learning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/learning')>()),
  getMyLearningMapIndex: vi.fn(),
  getTopicsBatch: vi.fn(),
  getTopicIndex: vi.fn().mockResolvedValue([]),
  getSubjectDependencies: vi.fn().mockResolvedValue([]),
  getTopicDetail: vi.fn(),
  recordMapExploration: vi.fn().mockResolvedValue({}),
}))

vi.mock('@/api/practice', () => ({
  listPracticeQuestions: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/composables/usePageLoading', () => ({
  usePageLoading: () => ({ increment: vi.fn(), decrement: vi.fn() }),
  // `@/router` imports these; its guards are never invoked under test.
  registerRouterTimeout: vi.fn(),
  markRouterNprogressActive: vi.fn(),
  globalLoadingCount: { value: 0 },
  completeGlobalLoading: vi.fn(),
}))

import {
  getMyLearningMapIndex,
  getTopicIndex,
  getTopicsBatch,
  getTopicDetail,
  recordMapExploration,
  type TopicIndexRow,
  type TopicResponse,
} from '@/api/learning'
import { resetKnowledgeAtlasCache } from '@/features/knowledge-atlas/useKnowledgeAtlas'
import LearningMapPage from './LearningMapPage.vue'

const mockIndex = vi.mocked(getMyLearningMapIndex)
const mockGetTopicIndex = vi.mocked(getTopicIndex)
const mockDetail = vi.mocked(getTopicDetail)
const mockRecord = vi.mocked(recordMapExploration)

// --- Fixtures ---

type IndexRow = {
  topic_id: string
  mastery_level: string
  next_review_at: string | null
  subject?: string | null
  domain?: string | null
  age_group?: string | null
}

const rows: IndexRow[] = []

function batchTopic(id: string, subject: string, domain: string): TopicResponse {
  return {
    id,
    topic_key: `key-${id}`,
    topic_type: 'CONCEPTUAL',
    subject,
    domain,
    name: `Topic ${id}`,
    name_zh: `主题 ${id}`,
    description: '',
    description_zh: null,
    age_range_start: 6,
    age_range_end: 8,
    age_group: 'mid',
    centrality: null,
    evidence: [],
    evidence_zh: null,
    assessment_prompt: null,
    assessment_prompt_zh: null,
    standards: [],
    ability_dimensions: null,
    deprecated: false,
    source_taxonomy: 'beijing',
    curriculum_standards: null,
  }
}

function indexTopic(id: string, subject: string, domain: string): TopicIndexRow {
  return { id, subject, domain, name: `Topic ${id}`, name_zh: `主题 ${id}`, age_group: 'mid' }
}

function mountPage(query: Record<string, string> = {}) {
  mockRoute.query = query
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': zhCN, 'en-US': enUS },
  })
  return mount(LearningMapPage, { global: { plugins: [i18n] } })
}

/** Seed the slim progress index + taxonomy index the atlas loads on entry. */
function seedAtlasData() {
  mockIndex.mockImplementation(async () => rows.map((r) => ({ ...r })))
  mockGetTopicIndex.mockImplementation(async () =>
    rows.map((r) => indexTopic(r.topic_id, r.subject ?? 'mathematics', r.domain ?? 'Addition')),
  )
  vi.mocked(getTopicsBatch).mockImplementation(async (batch: string[]) =>
    batch.map((id) => {
      const row = rows.find((r) => r.topic_id === id)
      return batchTopic(id, row?.subject ?? 'mathematics', row?.domain ?? 'Addition')
    }),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  rows.length = 0
  mockRoute.query = {}
  resetKnowledgeAtlasCache()
  mockDetail.mockResolvedValue({ ...batchTopic('topic-2', 'mathematics', 'Addition') })
})

// --- Atlas-only shell (Task 7) ---

describe('LearningMapPage — atlas-only shell', () => {
  it('renders no view tabs or retired views and always shows the atlas body', async () => {
    seedAtlasData()
    const wrapper = mountPage({ view: 'ocean' })
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-test="knowledge-atlas-page"]').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'VanTabs' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'VanTab' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'KnowledgeOcean' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'ClusterMap' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'GraphMap' }).exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SubjectTabs' }).exists()).toBe(false)
    expect(wrapper.find('.ocean-preview').exists()).toBe(false)
    wrapper.unmount()
  })

  it('asserts the retired views and preview popups are gone from source', () => {
    expect(pageSource).not.toContain('van-tabs')
    expect(pageSource).not.toContain('van-tab ')
    expect(pageSource).not.toContain('KnowledgeOcean')
    expect(pageSource).not.toContain('ClusterMap')
    expect(pageSource).not.toContain('GraphMap')
    expect(pageSource).not.toContain('SubjectTabs')
    expect(pageSource).not.toContain('ocean-preview')
    expect(pageSource).not.toContain('van-popup')
  })

  it('renders the atlas for every legacy view value (ocean, list, graph, empty, undefined)', async () => {
    seedAtlasData()
    const queries: Array<Record<string, string>> = [
      { view: 'ocean' },
      { view: 'list' },
      { view: 'graph' },
      { view: '' },
      {},
    ]
    for (const query of queries) {
      const wrapper = mountPage(query)
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-test="knowledge-atlas-page"]').exists()).toBe(true)
      wrapper.unmount()
    }
  })

  it('normalises ?new=<topic> into the atlas topic query', async () => {
    seedAtlasData()
    const wrapper = mountPage({ new: 'topic-9' })
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-test="knowledge-atlas-page"]').exists()).toBe(true)
    // The page rewrites the URL to the atlas form (view=atlas&topic=…).
    const rewrite = mockRouterReplace.mock.calls.find(
      (args) => args?.[0]?.query?.topic === 'topic-9',
    )
    expect(rewrite).toBeTruthy()
    wrapper.unmount()
  })

  it('does not rewrite the URL and lands on D for a complete deep link', async () => {
    rows.push({
      topic_id: 'topic-2',
      mastery_level: 'available',
      next_review_at: null,
      subject: 'mathematics',
      domain: 'Addition',
      age_group: 'mid',
    })
    seedAtlasData()
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics', domain: 'Addition', topic: 'topic-2' })
    await flushPromises()
    await nextTick()

    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(mockRouterReplace).not.toHaveBeenCalled()
    const atlas = wrapper.findComponent({ name: 'KnowledgeAtlas' })
    expect(atlas.exists()).toBe(true)
    expect((atlas.props('snapshot') as { level: string }).level).toBe('D')
    wrapper.unmount()
  })

  it('lands on D and completes the URL for a topic-only query', async () => {
    rows.push({
      topic_id: 'topic-2',
      mastery_level: 'available',
      next_review_at: null,
      subject: 'mathematics',
      domain: 'Addition',
      age_group: 'mid',
    })
    seedAtlasData()
    /** The last rewrite — the earlier one only normalises the legacy key. */
    const lastReplaceQuery = () =>
      mockRouterReplace.mock.calls.at(-1)?.[0]?.query

    // PracticeResultSummary's way back: subject + topic, no domain.
    const partial = mountPage({ view: 'atlas', subject: 'mathematics', topic: 'topic-2' })
    await flushPromises()
    await nextTick()
    expect((partial.findComponent({ name: 'KnowledgeAtlas' }).props('snapshot') as { level: string }).level).toBe('D')
    expect(lastReplaceQuery()).toEqual({
      view: 'atlas',
      subject: 'mathematics',
      domain: 'Addition',
      topic: 'topic-2',
    })
    partial.unmount()

    // ?new=<topicId> alone: no subject, no domain, still the topic's real level.
    mockRouterReplace.mockClear()
    const bare = mountPage({ new: 'topic-2' })
    await flushPromises()
    await nextTick()
    expect((bare.findComponent({ name: 'KnowledgeAtlas' }).props('snapshot') as { level: string }).level).toBe('D')
    expect(lastReplaceQuery()).toEqual({
      view: 'atlas',
      subject: 'mathematics',
      domain: 'Addition',
      topic: 'topic-2',
    })
    bare.unmount()
  })

  it('renders the atlas for any /learning view value without rewriting atlas deep links', async () => {
    seedAtlasData()
    const wrapper = mountPage({ view: 'atlas' })
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[data-test="knowledge-atlas-page"]').exists()).toBe(true)
    expect(mockRouterReplace).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

// --- Back navigation across the four levels (Task 7) ---

describe('LearningMapPage — atlas back navigation', () => {
  beforeEach(() => {
    rows.push({
      topic_id: 'topic-2',
      mastery_level: 'available',
      next_review_at: null,
      subject: 'mathematics',
      domain: 'Addition',
      age_group: 'mid',
    })
    seedAtlasData()
  })

  function backOf(wrapper: ReturnType<typeof mountPage>) {
    return (wrapper.vm as unknown as { onAtlasBack: () => void }).onAtlasBack
  }

  it('D → C keeps subject+domain and drops topic', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics', domain: 'Addition', topic: 'topic-2' })
    await flushPromises()
    backOf(wrapper)()
    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: 'Addition' },
    })
    wrapper.unmount()
  })

  it('C → B keeps subject and drops domain+topic', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics', domain: 'Addition' })
    await flushPromises()
    backOf(wrapper)()
    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics' },
    })
    wrapper.unmount()
  })

  it('B → A drops everything', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics' })
    await flushPromises()
    backOf(wrapper)()
    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas' },
    })
    wrapper.unmount()
  })

  it('A → browser back', async () => {
    const wrapper = mountPage({ view: 'atlas' })
    await flushPromises()
    backOf(wrapper)()
    expect(mockRouterBack).toHaveBeenCalled()
    expect(mockRouterPush).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

// --- Search + telemetry wiring (Task 7) ---

describe('LearningMapPage — search and exploration wiring', () => {
  beforeEach(() => {
    rows.push(
      { topic_id: 'topic-2', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 'topic-7', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
    )
    seedAtlasData()
  })

  it('pushes the atlas query when a search result is picked', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics' })
    await flushPromises()
    await nextTick()

    const search = wrapper.findComponent({ name: 'AtlasSearch' })
    expect(search.exists()).toBe(true)
    // The panel is fed the loaded topic index (not the progress rows).
    expect(search.props('rows')).toEqual([
      indexTopic('topic-2', 'mathematics', 'Addition'),
      indexTopic('topic-7', 'mathematics', 'Addition'),
    ])
    search.vm.$emit('pick', indexTopic('topic-7', 'mathematics', 'Addition'))
    await flushPromises()

    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: 'Addition', topic: 'topic-7' },
    })
    wrapper.unmount()
  })

  it('pushes a raw domain string (with ampersand) for a picked row', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics' })
    await flushPromises()
    await nextTick()

    const search = wrapper.findComponent({ name: 'AtlasSearch' })
    search.vm.$emit('pick', indexTopic('topic-7', 'mathematics', 'Grammar & Punctuation'))
    await flushPromises()

    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: 'Grammar & Punctuation', topic: 'topic-7' },
    })
    wrapper.unmount()
  })

  it('uses the __other__ domain bucket for a row with no domain', async () => {
    const wrapper = mountPage({ view: 'atlas', subject: 'mathematics' })
    await flushPromises()
    await nextTick()

    const search = wrapper.findComponent({ name: 'AtlasSearch' })
    search.vm.$emit('pick', indexTopic('topic-7', 'mathematics', ''))
    await flushPromises()

    expect(mockRouterPush).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: '__other__', topic: 'topic-7' },
    })
    wrapper.unmount()
  })

  it('records zoom level 2 when the atlas zooms in', async () => {
    const wrapper = mountPage({ view: 'atlas' })
    await flushPromises()
    await nextTick()

    const atlas = wrapper.findComponent({ name: 'KnowledgeAtlas' })
    atlas.vm.$emit('zoom', 2)
    atlas.vm.$emit('interact')
    await flushPromises()
    wrapper.unmount()
    await flushPromises()

    expect(mockRecord).toHaveBeenCalledTimes(1)
    const payload = mockRecord.mock.calls[0][0] as { max_zoom_level: number; topic_selected: boolean }
    expect(payload.max_zoom_level).toBe(2)
    expect(payload.topic_selected).toBe(false)
  })

  it('records a topic selection, stripping the topic: prefix', async () => {
    const wrapper = mountPage({ view: 'atlas' })
    await flushPromises()
    await nextTick()

    const atlas = wrapper.findComponent({ name: 'KnowledgeAtlas' })
    atlas.vm.$emit('topic', 'topic:topic-7')
    await flushPromises()
    wrapper.unmount()
    await flushPromises()

    expect(mockRecord).toHaveBeenCalledTimes(1)
    const payload = mockRecord.mock.calls[0][0] as { topic_selected: boolean; selected_topic_id: string }
    expect(payload.topic_selected).toBe(true)
    expect(payload.selected_topic_id).toBe('topic-7')
  })
})

// --- Atlas listeners / KeepAlive (Task 4 shell, kept) ---

describe('LearningMap unified shell', () => {
  beforeEach(() => {
    mockRouterPush.mockClear()
    mockRouterReplace.mockClear()
    vi.clearAllMocks()
    resetKnowledgeAtlasCache()
  })

  it('registers atlas listeners after initial direct atlas mount', async () => {
    mockRoute.query = { view: 'atlas' }
    const add = vi.spyOn(window, 'addEventListener')
    const docAdd = vi.spyOn(document, 'addEventListener')
    const wrapper = mount(LearningMapPage, {
      global: {
        plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN, 'en-US': enUS } })],
      },
    })
    await flushPromises()
    await nextTick()
    expect(add).toHaveBeenCalledWith('resize', expect.any(Function))
    expect(docAdd).toHaveBeenCalledWith('keydown', expect.any(Function))
    wrapper.unmount()
    add.mockRestore()
    docAdd.mockRestore()
  })

  it('re-registers atlas listeners after KeepAlive deactivate/activate', async () => {
    const source = readFileSync(resolve(__dirname, './LearningMapPage.vue'), 'utf8')
    expect(source).toContain('onActivated(async () => {')
    expect(source).toContain('startAtlasListeners()')
    expect(source).toContain('stopAtlasListeners()')
  })

  it('has no view switch to clear deep-link keys — the atlas owns every query', async () => {
    const source = readFileSync(resolve(__dirname, './LearningMapPage.vue'), 'utf8')
    expect(source).not.toContain('onShellViewChange')
    expect(source).not.toContain('van-tabs')
    expect(source).not.toContain('viewMode')
  })

  it('renders the atlas in the unified shell for a direct atlas deep link', async () => {
    mockRoute.query = { view: 'atlas' }
    const wrapper = mount(LearningMapPage, {
      global: {
        plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN, 'en-US': enUS } })],
      },
    })
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[data-test="knowledge-atlas-page"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('loads atlas data on first entry without subject/topic query', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('nka-root') ? 500 : 0
      })
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('nka-root') ? 700 : 0
      })
    mockRoute.query = { view: 'atlas' }
    mockGetTopicIndex.mockImplementation(async () => [
      indexTopic('topic-1', 'mathematics', 'Addition'),
    ])
    rows.push({ topic_id: 'topic-1', mastery_level: 'mastered', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' })
    mockIndex.mockImplementation(async () => rows.map((r) => ({ ...r })))
    const wrapper = mount(LearningMapPage, {
      global: {
        plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN, 'en-US': enUS } })],
      },
    })
    await flushPromises()
    await nextTick()

    expect(mockIndex).toHaveBeenCalled()
    expect(mockGetTopicIndex).toHaveBeenCalled()
    expect(wrapper.find('button[data-id="subject:mathematics"]').exists()).toBe(true)
    expect(wrapper.find('.nka-message').exists()).toBe(false)
    wrapper.unmount()
  })
})

// --- Layout contract (#246) — kept ---

describe('LearningMapPage — layout contract (#246)', () => {
  it('reserves TabBar clearance with --child-tabbar-height, not Vant\'s private variable', () => {
    // R6: page uses 100dvh, not 100vh
    expect(pageSource).toContain('100dvh')
    expect(pageSource).not.toMatch(/min-height:\s*100vh\s*[;}]/)
    // R8: padding-bottom reserves the floating TabBar band using the
    // child-owned token. That token already includes the safe area, so adding
    // env(safe-area-inset-bottom) here would count the inset twice.
    expect(pageSource).toContain('--child-tabbar-height')
    expect(pageSource).not.toContain('env(safe-area-inset-bottom)')
  })

  it('clay.css defines the child-owned TabBar token from the shared capsule geometry', () => {
    // ?raw doesn't work for .css in vitest (Vite injects CSS as stylesheets),
    // so read the file directly. The token follows the floating capsule's
    // occupied height rather than a hard-coded bar height.
    const clay = readFileSync(resolve(__dirname, '../../assets/clay.css'), 'utf8')
    expect(clay).toMatch(/--child-tabbar-height:\s*var\(--liquid-nav-occupied\)/)
  })

  it('no in-app source still references Vant\'s private tabbar height variable', () => {
    // R7: --van-tabbar-height is declared nowhere in the repo, so the existing
    // calc() relied on a Vant internal. Every in-app reference must use the
    // child-owned token. The only allowed mention is the explanatory comment
    // in clay.css.
    const clay = readFileSync(resolve(__dirname, '../../assets/clay.css'), 'utf8')
    const clayNoComment = clay.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(pageSource).not.toContain('--van-tabbar-height')
    expect(layoutSource).not.toContain('--van-tabbar-height')
    expect(clayNoComment).not.toContain('--van-tabbar-height')
  })

  it('keeps the atlas body flexed and searchable without map-switching tabs', () => {
    expect(pageSource).toMatch(/unified-atlas-body/)
    expect(pageSource).toContain('AtlasSearch')
    expect(pageSource).not.toContain('learning-shell-tabs')
  })
})
