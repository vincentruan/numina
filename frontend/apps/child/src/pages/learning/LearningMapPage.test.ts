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

type IndexRow = {
  topic_id: string
  mastery_level: string
  next_review_at: string | null
  subject?: string | null
  domain?: string | null
  age_group?: string | null
}

const rows: IndexRow[] = []

vi.mock('@/api/learning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/learning')>()),
  getMyLearningMapIndex: vi.fn(),
  getTopicsBatch: vi.fn(),
  getClusters: vi.fn().mockResolvedValue([]),
  getBridges: vi.fn().mockResolvedValue([]),
  getTopicIndex: vi.fn().mockResolvedValue([]),
  getSubjectDependencies: vi.fn().mockResolvedValue([]),
  recordMapExploration: vi.fn().mockResolvedValue({}),
}))

const mockRouterPush = vi.fn()
const mockRouterReplace = vi.fn()
const mockRoute = { query: { view: 'ocean' } as Record<string, string>, path: '/learning' }
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace }),
  useRoute: () => mockRoute,
}))

vi.mock('@/composables/usePageLoading', () => ({
  usePageLoading: () => ({ increment: vi.fn(), decrement: vi.fn() }),
}))

const showToastMock = vi.fn()
vi.mock('vant', () => ({
  showToast: (...args: unknown[]) => showToastMock(...args),
  showFailToast: (...args: unknown[]) => showToastMock(...args),
  showSuccessToast: (...args: unknown[]) => showToastMock(...args),
}))

import {
  getMyLearningMapIndex,
  getTopicsBatch,
  getTopicIndex,
  getSubjectDependencies,
} from '@/api/learning'
import { resetKnowledgeAtlasCache } from '@/features/knowledge-atlas/useKnowledgeAtlas'
import LearningMapPage from './LearningMapPage.vue'

const mockIndex = vi.mocked(getMyLearningMapIndex)
const mockBatch = vi.mocked(getTopicsBatch)
const mockGetTopicIndex = vi.mocked(getTopicIndex)
const mockGetSubjectDependencies = vi.mocked(getSubjectDependencies)

// --- Fixtures ---

function batchTopic(id: string, subject: string, domain: string) {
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

function mountPage() {
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': zhCN, 'en-US': enUS },
  })
  return mount(LearningMapPage, { global: { plugins: [i18n] } })
}

/** Click the "list" view toggle so ClusterMap renders (default is continent view). */
async function switchToListView(wrapper: ReturnType<typeof mountPage>) {
  const viewTabs = wrapper.findComponent({ name: 'VanTabs' })
  viewTabs.vm.$emit('update:active', 'list')
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  rows.length = 0
  mockIndex.mockImplementation(async () => rows.map((r) => ({ ...r })))
  mockBatch.mockImplementation(async (ids: string[]) =>
    ids.map((id) => {
      const row = rows.find((r) => r.topic_id === id)!
      return batchTopic(id, row.subject ?? 'mathematics', row.domain ?? 'Addition')
    }),
  )
})

// --- Tests ---

describe('LearningMapPage — cluster map integration', () => {
  it('renders subject tabs from the slim index before any topic detail loads', async () => {
    rows.push(
      { topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Units', age_group: 'mid' },
    )
    const wrapper = mountPage()
    await flushPromises()
    await switchToListView(wrapper)

    // Tabs come from the index alone — getClusters is not what builds them.
    const tabs = wrapper.findAll('.subject-tab')
    expect(tabs.length).toBe(2)
    expect(wrapper.findAll('.cluster-territory').length).toBeGreaterThan(0)
  })

  it('loads topic detail only for the selected subject (R10)', async () => {
    rows.push(
      { topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Units', age_group: 'mid' },
    )
    mountPage()
    await flushPromises()

    expect(mockBatch).toHaveBeenCalledTimes(1)
    const firstCallIds = mockBatch.mock.calls[0][0]
    // "mathematics" sorts before "science", so it is the default tab.
    expect(firstCallIds).toEqual(['t1'])
  })

  it('fetches the newly selected subject when the tab changes', async () => {
    rows.push(
      { topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Units', age_group: 'mid' },
    )
    const wrapper = mountPage()
    await flushPromises()

    const tabs = wrapper.findAll('.subject-tab')
    wrapper.findComponent({ name: 'SubjectTabs' }).vm.$emit('update:modelValue', tabs[1].text().includes('生物') ? 'biology' : 'science')
    await flushPromises()

    expect(mockBatch).toHaveBeenCalledTimes(2)
    expect(mockBatch.mock.calls[1][0]).toEqual(['t2'])
  })

  it('does not refetch a subject already loaded', async () => {
    rows.push(
      { topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Units', age_group: 'mid' },
    )
    const wrapper = mountPage()
    await flushPromises()
    expect(mockBatch).toHaveBeenCalledTimes(1)

    const tabs = wrapper.findAll('.subject-tab')
    wrapper.findComponent({ name: 'SubjectTabs' }).vm.$emit('update:modelValue', tabs[1].text().includes('生物') ? 'biology' : 'science')
    await flushPromises()
    wrapper.findComponent({ name: 'SubjectTabs' }).vm.$emit('update:modelValue', 'mathematics')
    await flushPromises()

    // Back to mathematics — cached, so still only the two initial fetches.
    expect(mockBatch).toHaveBeenCalledTimes(2)
  })

  it('does not fire a duplicate batch request for the initially selected subject', async () => {
    rows.push({
      topic_id: 't1',
      mastery_level: 'available',
      next_review_at: null,
      subject: 'mathematics',
      domain: 'Addition',
      age_group: 'mid',
    })
    // Hold the batch open so the selectedSubject watcher runs while the first
    // fetch is still in flight — that interleaving is what produced the
    // duplicate request on a real (slow) network.
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    mockBatch.mockImplementationOnce(async (ids: string[]) => {
      await gate
      return ids.map((id) => batchTopic(id, 'mathematics', 'Addition'))
    })

    const wrapper = mountPage()
    await flushPromises()
    // Both load() and the watcher have now had a chance to start a fetch.
    expect(mockBatch).toHaveBeenCalledTimes(1)

    release()
    await flushPromises()
    wrapper.unmount()
  })

  it('keeps an active subject tab when a bridge targets a subject with no progress', async () => {
    rows.push({
      topic_id: 't1',
      mastery_level: 'available',
      next_review_at: null,
      subject: 'mathematics',
      domain: 'Addition',
      age_group: 'mid',
    })
    const wrapper = mountPage()
    await flushPromises()
    await switchToListView(wrapper)

    // A bridge to a subject the child has no progress in — no tab exists for it.
    wrapper.findAllComponents({ name: 'ClusterMap' })[0]?.vm.$emit('switchSubject', 'personal_social')
    await flushPromises()

    expect(wrapper.findComponent({ name: 'SubjectTabs' }).props('modelValue')).toBe('mathematics')
    expect(showToastMock).toHaveBeenCalled()
  })

  it('shows the empty state when the child has no progress at all', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.learning-map-page').exists()).toBe(true)
    expect(wrapper.find('.empty-state').exists()).toBe(true)
    expect(wrapper.findAll('.subject-tab')).toHaveLength(0)
    expect(mockBatch).not.toHaveBeenCalled()
  })

  it('surfaces an error message when the index request fails', async () => {
    mockIndex.mockRejectedValue(new Error('boom'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.error-msg').exists()).toBe(true)
  })
})

// --- Knowledge ocean (#208) ---

describe('LearningMapPage — knowledge ocean default view (R1)', () => {
  beforeEach(() => {
    mockGetTopicIndex.mockImplementation(async () => [
      { id: 't1', subject: 'mathematics', domain: 'Addition', name: 'Add', name_zh: '加', age_group: 'mid' },
      { id: 't2', subject: 'mathematics', domain: 'Addition', name: 'Add more', name_zh: '再加', age_group: 'mid' },
      { id: 't3', subject: 'science', domain: 'Forces', name: 'Push', name_zh: '推', age_group: 'mid' },
    ])
    mockGetSubjectDependencies.mockImplementation(async () => [
      { topic_id: 't2', prerequisite_id: 't1', strength: 'hard' },
    ])
  })

  it('renders the knowledge ocean as the default view (R1)', async () => {
    rows.push(
      { topic_id: 't1', mastery_level: 'mastered', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't3', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Forces', age_group: 'mid' },
    )
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.findComponent({ name: 'KnowledgeOcean' }).exists()).toBe(true)
    // The shell's first tab group owns the active view.
    expect(wrapper.findComponent({ name: 'VanTabs' }).props('active')).toBe('ocean')
  })

  it('shows ocean islands for subjects the child has zero progress in (R2, AE1)', async () => {
    // Zero progress rows — only the topic index exists.
    const wrapper = mountPage()
    await flushPromises()

    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    expect(ocean.exists()).toBe(true)
    const props = ocean.props() as unknown as { subjects: Array<{ id: string; masteryRatio: number }> }
    // Islands from the topic index, not progress
    expect(props.subjects.map((s) => s.id).sort()).toEqual(['mathematics', 'science'])
    // All heavily veiled (AE1)
    for (const s of props.subjects) {
      expect(s.masteryRatio).toBe(0)
    }
  })

  it('renders no empty state when progress is empty but topics exist (R2)', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('.empty-state').exists()).toBe(false)
    expect(wrapper.find('.ocean-sea').exists()).toBe(true)
  })
})

describe('LearningMapPage — ocean preview and exploration wiring (R6, R8, R11)', () => {
  beforeEach(() => {
    mockGetTopicIndex.mockImplementation(async () => [
      { id: 't1', subject: 'mathematics', domain: 'Addition', name: 'Add', name_zh: '加', age_group: 'mid' },
      { id: 't2', subject: 'mathematics', domain: 'Addition', name: 'Add more', name_zh: '再加', age_group: 'mid' },
      { id: 't3', subject: 'science', domain: 'Forces', name: 'Push', name_zh: '推', age_group: 'mid' },
    ])
    mockGetSubjectDependencies.mockImplementation(async () => [
      { topic_id: 't2', prerequisite_id: 't1', strength: 'hard' },
    ])
    rows.push(
      { topic_id: 't1', mastery_level: 'mastered', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't3', mastery_level: 'available', next_review_at: null, subject: 'science', domain: 'Forces', age_group: 'mid' },
    )
  })

  it('shows a preview popup when an island is tapped (R6, AE2)', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    ocean.vm.$emit('previewSubject', 'science')
    await flushPromises()

    expect(wrapper.find('.ocean-preview').exists()).toBe(true)
    // Page mounts with locale zh-CN — display names follow the app language
    expect(wrapper.find('.ocean-preview__title').text()).toBe('科学')
  })

  it('preview continue button descends into the subject (AE2)', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    ocean.vm.$emit('previewSubject', 'science')
    await flushPromises()

    await wrapper.find('.ocean-preview__btn').trigger('click')
    await flushPromises()

    // Descended: the ocean now receives the selected subject
    const props = ocean.props() as unknown as { selectedSubject: string }
    expect(props.selectedSubject).toBe('science')
    // Dependencies were loaded for the subject (R9), pinned to the taxonomy
    // the map is rendering (UI locale — zh-CN in tests → beijing).
    expect(mockGetSubjectDependencies).toHaveBeenCalledWith('science', 'beijing')
  })

  it('double-tap descend passes dependency edges down for the constellation (R9)', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    ocean.vm.$emit('selectSubject', 'mathematics')
    await flushPromises()
    ocean.vm.$emit('selectDomain', { subject: 'mathematics', domain: 'Addition' })
    await flushPromises()

    const props = ocean.props() as unknown as {
      topics: Array<{ id: string }>
      edges: Array<{ topic_id: string }>
    }
    expect(props.topics.map((t) => t.id).sort()).toEqual(['t1', 't2'])
    expect(props.edges).toHaveLength(1)
  })

  it('topic selection navigates to the topic page (F2)', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    ocean.vm.$emit('selectTopic', { id: 't2' })
    await flushPromises()

    expect(mockRouterPush).toHaveBeenCalledWith('/learning/topic/t2')
  })

  it('flushes exploration telemetry on unmount, even with no selection (R11, R12, AE4)', async () => {
    const { recordMapExploration } = await import('@/api/learning')
    const mockRecord = vi.mocked(recordMapExploration)
    mockRecord.mockClear()
    mockRecord.mockResolvedValue({} as never)

    const wrapper = mountPage()
    await flushPromises()
    oceanZoomViaEvents(wrapper, 1)
    wrapper.unmount()
    await flushPromises()

    expect(mockRecord).toHaveBeenCalledTimes(1)
    const payload = mockRecord.mock.calls[0][0]
    expect(payload.topic_selected).toBe(false)
    expect(payload.max_zoom_level).toBe(1)
  })

  function oceanZoomViaEvents(
    wrapper: ReturnType<typeof mountPage>,
    level: number,
  ) {
    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    ocean.vm.$emit('zoomed', level)
    ocean.vm.$emit('interacted')
  }
})

describe('LearningMapPage — topic index fetch failure surfaces (M-1)', () => {
  beforeEach(() => {
    rows.push({ topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' })
    mockGetTopicIndex.mockRejectedValue(new Error('network down'))
  })

  it('shows the error state when the topic index fetch fails', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('.error-msg').exists()).toBe(true)
  })

  it('does NOT render the ocean when the topic index fails (R2 must not be silently unfulfilled)', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.findComponent({ name: 'KnowledgeOcean' }).exists()).toBe(false)
  })
})

// --- Subject tab counts (#246 A / KTD2) ---

describe('LearningMapPage — subject tab counts match the islands (#246)', () => {
  beforeEach(() => {
    mockGetTopicIndex.mockImplementation(async () => [
      { id: 't1', subject: 'mathematics', domain: 'Addition', name: 'Add', name_zh: '加', age_group: 'mid' },
      { id: 't2', subject: 'mathematics', domain: 'Addition', name: 'Add more', name_zh: '再加', age_group: 'mid' },
      { id: 't3', subject: 'mathematics', domain: 'Addition', name: 'Add again', name_zh: '又加', age_group: 'mid' },
      { id: 't4', subject: 'science', domain: 'Forces', name: 'Push', name_zh: '推', age_group: 'mid' },
      { id: 't5', subject: 'biology', domain: 'Cells', name: 'Cell', name_zh: '细胞', age_group: 'mid' },
    ])
  })

  it('shows the topic-index total, not the progress-row count, and renders zero', async () => {
    // mathematics: 3 progress rows of 3 index rows; biology: 0 progress of 1.
    rows.push(
      { topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't2', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
      { topic_id: 't3', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' },
    )
    const wrapper = mountPage()
    await flushPromises()

    const tabs = wrapper.findAll('.subject-tab')
    const badgeFor = (subjectLabelFragment: string) => {
      const tab = tabs.find((t) => t.find('.subject-tab__label').text().includes(subjectLabelFragment))
      return tab?.find('.subject-tab__badge')
    }
    // tab count == topicCount passed to the ocean for the same subject
    const ocean = wrapper.findComponent({ name: 'KnowledgeOcean' })
    const props = ocean.props() as unknown as { subjects: Array<{ id: string; topicCount: number }> }
    const mathIsland = props.subjects.find((s) => s.id === 'mathematics')!
    expect(mathIsland.topicCount).toBe(3)
    expect(badgeFor('数学')?.text()).toBe('3')
    // A subject with index rows but no progress still gets a tab, showing 1.
    expect(badgeFor('生物')?.text()).toBe('1')
  })

  it('skips index rows with an empty subject', async () => {
    mockGetTopicIndex.mockImplementation(async () => [
      { id: 't1', subject: 'mathematics', domain: 'Addition', name: 'Add', name_zh: '加', age_group: 'mid' },
      { id: 't9', subject: '', domain: 'Orphan', name: 'Orphan', name_zh: '孤儿', age_group: 'mid' },
    ])
    rows.push({
      topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid',
    })
    const wrapper = mountPage()
    await flushPromises()

    const labels = wrapper.findAll('.subject-tab__label').map((l) => l.text())
    expect(labels).toHaveLength(1)
  })
})

// --- Layout contract (#246 B / C / D) ---

describe('LearningMapPage — layout contract (#246)', () => {
  beforeEach(() => {
    mockGetTopicIndex.mockImplementation(async () => [
      { id: 't1', subject: 'mathematics', domain: 'Addition', name: 'Add', name_zh: '加', age_group: 'mid' },
    ])
    rows.push({
      topic_id: 't1', mastery_level: 'available', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid',
    })
  })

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

  it('uses Vant tabs and a view-mode Vant tab change for map switching', async () => {
    const wrapper = mountPage()
    await flushPromises()

    const viewTabs = wrapper.findComponent({ name: 'VanTabs' })
    expect(wrapper.findAllComponents({ name: 'VanTabs' }).length).toBeGreaterThanOrEqual(1)
    expect(viewTabs.props('active')).toBe('ocean')

    viewTabs.vm.$emit('update:active', 'list')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'ClusterMap' }).exists()).toBe(true)
  })

  it('centers bottom preview popups and keeps them above the TabBar', () => {
    expect(pageSource).not.toMatch(/maxWidth:\s*['"]400px/)
    expect(pageSource).not.toMatch(/margin:\s*['"]0 auto/)
    const popups = pageSource.match(/<van-popup[\s\S]*?<\/van-popup>/g) ?? []
    expect(popups).toHaveLength(2)
    for (const popup of popups) {
      expect(popup).toContain('position="bottom"')
      expect(popup).toContain('class="ocean-preview-popup"')
      expect(popup).toContain('safe-area-inset-bottom')
    }
    expect(pageSource).toMatch(/\.ocean-preview-popup\s*\{[\s\S]*?max-width:\s*400px/)
    expect(pageSource).toMatch(/\.ocean-preview-popup\s*\{[\s\S]*?margin-inline:\s*auto/)
    expect(pageSource).toMatch(/\.ocean-preview-popup\s*\{[\s\S]*?padding-bottom:\s*calc\(/)
  })
})

describe('LearningMap unified shell', () => {
  beforeEach(() => {
    mockRouterPush.mockClear()
    mockRouterReplace.mockClear()
    mockRoute.query = { view: 'ocean' }
    vi.clearAllMocks()
    resetKnowledgeAtlasCache()
  })

  it('registers atlas listeners after initial direct atlas mount', async () => {
    mockRoute.query = { view: 'atlas' }
    const add = vi.spyOn(window, 'addEventListener')
    const docAdd = vi.spyOn(document, 'addEventListener')
    const wrapper = mount(LearningMapPage, {
      global: {
        mocks: { $route: mockRoute },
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

  it('clears atlas deep-link keys when switching to a map view', async () => {
    mockRoute.query = { view: 'atlas', subject: 'mathematics', topic: 'topic-2' }
    const wrapper = mount(LearningMapPage, {
      global: {
        mocks: { $route: mockRoute },
        plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN, 'en-US': enUS } })],
      },
    })
    await flushPromises()
    await nextTick()
    mockRouterReplace.mockClear()
    ;(wrapper.vm as unknown as { onShellViewChange: (view: string) => void }).onShellViewChange('ocean')
    expect(mockRouterReplace).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'ocean' },
    })
    wrapper.unmount()
  })

  it('renders the atlas in the unified shell when view=atlas', async () => {
    mockRoute.query = { view: 'atlas' }
    const wrapper = mount(LearningMapPage, {
      global: {
        mocks: { $route: mockRoute },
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
      { id: 'topic-1', subject: 'mathematics', domain: 'Addition', name: 'Addition', name_zh: '加法', age_group: 'mid' },
    ])
    rows.push({ topic_id: 'topic-1', mastery_level: 'mastered', next_review_at: null, subject: 'mathematics', domain: 'Addition', age_group: 'mid' })
    const wrapper = mount(LearningMapPage, {
      global: {
        mocks: { $route: mockRoute },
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
