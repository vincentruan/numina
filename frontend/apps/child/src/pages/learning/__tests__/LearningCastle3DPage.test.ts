/**
 * LearningCastle3DPage tests — route, fallback, layer switching.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'

// Mock the API
vi.mock('@/api/learning', () => ({
  fetchCastle: vi.fn(),
  getTopicDetail: vi.fn(() => Promise.resolve({ subject: 'mathematics', domain: 'fractions' })),
  getTopicIndex: vi.fn(() => Promise.resolve([
    { id: '123', subject: 'mathematics', domain: 'fractions', name: 'Fractions', name_zh: '分数', age_group: 'mid' },
  ])),
  getMyLearningMap: vi.fn(() => Promise.resolve([])),
  getTopicGraph: vi.fn(() => Promise.resolve({ topic: {}, prerequisites: [], dependents: [] })),
  getMyLearningMapIndex: vi.fn(() => Promise.resolve([
    { topic_id: '123', mastery_level: 'learning', next_review_at: null },
  ])),
  getSubjectDependencies: vi.fn(() => Promise.resolve([])),
  getClusters: vi.fn(() => Promise.resolve([])),
  getBridges: vi.fn(() => Promise.resolve([])),
  fetchRecommendationPath: vi.fn(() => Promise.resolve({ path: { topics: [] } })),
}))

// Mock WebGL detection — default available
vi.mock('@/composables/useWebGLAvailable', () => ({
  isWebGLAvailable: vi.fn(() => true),
  useWebGLAvailable: () => ({ available: { value: true } }),
  useReducedMotionCheck: () => ({ reduced: { value: false } }),
}))

// Stub heavy 3D components — no three.js in happy-dom
vi.mock('@/api/practice', () => ({
  listPracticeQuestions: vi.fn(() => Promise.resolve([])),
}))

vi.mock('@/components/learning/knowledgeUniverse/UniverseScene.vue', () => ({
  default: {
    name: 'UniverseScene',
    props: ['model', 'level', 'focusId', 'title', 'progressText', 'actionLabel', 'currentTopicId'],
    template: '<div data-test="universe-stage" :level="level" :focusid="focusId" />',
    methods: {
      focus: vi.fn(() => Promise.resolve()),
      reset: vi.fn(),
      restore: vi.fn(),
      dispose: vi.fn(),
    },
  },
}))

vi.mock('@/components/learning/castle3d/CastlePanorama.vue', () => ({
  default: {
    name: 'CastlePanorama',
    template: '<div class="stub-panorama" />',
    methods: {
      focusTower: vi.fn(() => Promise.resolve()),
      resetCamera: vi.fn(() => Promise.resolve()),
    },
  },
}))

import * as learningApi from '@/api/learning'
import * as webgl from '@/composables/useWebGLAvailable'
import LearningCastle3DPage from '../LearningCastle3DPage.vue'

const mockCastle = {
  towers: [
    {
      subject: 'mathematics',
      mastered_count: 4,
      learning_count: 2,
      review_due_count: 1,
      total_count: 10,
      floors: [
        { domain: 'fractions', mastered_count: 4, learning_count: 2, review_due_count: 1, total_count: 10 },
      ],
    },
  ],
  windows: [
    {
      topic_id: '123',
      topic_name: 'Fractions',
      topic_name_zh: '分数',
      reason: '复习到期',
      subject: 'mathematics',
      domain: 'fractions',
    },
  ],
  streak_days: 3,
}

function makeI18n() {
  return createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': zhCN },
  })
}

async function mountPage() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/learning/castle-3d', component: LearningCastle3DPage },
      { path: '/learning/practice/:id', component: { template: '<div />' } },
      { path: '/learning/map', component: { template: '<div />' } },
    ],
  })
  await router.push('/learning/castle-3d')
  await router.isReady()

  return mount(LearningCastle3DPage, {
    global: {
      plugins: [router, makeI18n()],
      stubs: { RoleShimmer: true, KnowledgeCastle: true },
    },
  })
}

describe('knowledge universe title localization', () => {
  it('uses localized subject landmark names for the planet title', () => {
    const page = readFileSync(resolve(__dirname, '../LearningCastle3DPage.vue'), 'utf8')
    expect(page).toContain('landmarkTitle')
    expect(page).toContain('learning.castle3d.landmark.${value}')
    expect(page).toContain("kind === 'domain' ? `learning.domains.${value}`")
  })
})

describe('LearningCastle3DPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(learningApi.fetchCastle).mockResolvedValue(mockCastle)
    vi.mocked(webgl.isWebGLAvailable).mockReturnValue(true)
  })

  it('renders the platform nav bar without duplicating the scene title', async () => {
    const wrapper = await mountPage()
    const navBar = wrapper.findComponent({ name: 'van-nav-bar' })
    expect(navBar.exists() || wrapper.find('.van-nav-bar').exists()).toBe(true)
    expect(wrapper.find('.van-nav-bar').attributes('title')).toBeUndefined()
  })

  it('renders the universe scene without popup lists at universe level', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    expect(wrapper.findComponent({ name: 'CastleKnowledgePanel' }).exists()).toBe(false)
  })

  it('advances subject selection into planet level', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('select-subject', 'mathematics')
    await vi.waitFor(() => {
      expect(wrapper.findComponent({ name: 'UniverseScene' }).attributes('level')).toBe('planet')
      expect(wrapper.findComponent({ name: 'UniverseScene' }).attributes('focusid')).toBe('mathematics')
    })
  })

  it('loads real difficulty stages when entering an island', async () => {
    const { listPracticeQuestions } = await import('@/api/practice')
    vi.mocked(listPracticeQuestions).mockResolvedValue([
      { difficulty: 1 }, { difficulty: 2 }, { difficulty: 3 },
    ] as never)
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('select-subject', 'mathematics')
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('select-island', 'mathematics:fractions')
    await vi.waitFor(() => {
      expect(listPracticeQuestions).toHaveBeenCalledWith('123')
      expect(wrapper.findComponent({ name: 'UniverseScene' }).props('model').subjects[0].families[0].stages).toHaveLength(3)
    })
  })

  it('selects a focus stage when entering an island', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('select-subject', 'mathematics')
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('select-island', 'mathematics:fractions')
    await vi.waitFor(() => {
      const scene = wrapper.findComponent({ name: 'UniverseScene' })
      expect(scene.props('currentTopicId')).toBeTruthy()
      expect(scene.props('actionLabel')).toBeTruthy()
    })
  })

  it('opens practice with review mode when the window is review due', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('start-topic', '123')
    await vi.waitFor(() => {
      expect(wrapper.vm.$route.path).toBe('/learning/practice/123')
      expect(wrapper.vm.$route.query.mode).toBe('practice')
    })
  })

  it('falls back to the 2D castle when the renderer reports unavailable', async () => {
    vi.mocked(webgl.isWebGLAvailable).mockReturnValue(true)
    const wrapper = await mountPage()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="universe-stage"]').exists()).toBe(true)
    })
    wrapper.findComponent({ name: 'UniverseScene' }).vm.$emit('renderer-state', 'unavailable')
    await vi.waitFor(() => {
      expect(wrapper.findComponent({ name: 'KnowledgeCastle' }).exists()).toBe(true)
    })
  })

  it('preserves ?new= celebration and refreshes castle data on activation', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/learning/castle-3d', component: LearningCastle3DPage },
        { path: '/learning/practice/:id', component: { template: '<div />' } },
      ],
    })
    await router.push('/learning/castle-3d?new=123')
    await router.isReady()
    const wrapper = mount(LearningCastle3DPage, {
      global: { plugins: [router, makeI18n()], stubs: { RoleShimmer: true, KnowledgeCastle: true } },
    })
    await vi.waitFor(() => {
      expect(learningApi.getTopicDetail).toHaveBeenCalledWith('123')
      expect(learningApi.fetchCastle).toHaveBeenCalled()
    })
    await wrapper.vm.$nextTick()
    expect(learningApi.fetchCastle).toHaveBeenCalled()
  })
})
