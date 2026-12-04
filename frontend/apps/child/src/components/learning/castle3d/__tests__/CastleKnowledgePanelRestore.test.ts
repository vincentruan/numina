import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import zhCN from '@/i18n/locales/zh-CN'
import CastleKnowledgePanel from '@/components/learning/castle3d/CastleKnowledgePanel.vue'

const detail = { id: '1', topic_key: 'x', topic_type: 'concept', subject: 'mathematics', domain: 'fractions', name: 'X', name_zh: '分数', description: 'D', description_zh: '描述', age_range_start: null, age_range_end: null, age_group: '7', centrality: 0, evidence: [], evidence_zh: [], assessment_prompt: null, assessment_prompt_zh: null, standards: [], ability_dimensions: null, deprecated: false, source_taxonomy: 't', curriculum_standards: null }

vi.mock('@/api/learning', () => ({
  getTopicIndex: vi.fn(() => Promise.resolve([])),
  getMyLearningMap: vi.fn(() => Promise.resolve([])),
  getTopicGraph: vi.fn(() => Promise.resolve({ topic: detail, prerequisites: [], dependents: [] })),
  getTopicDetail: vi.fn(() => Promise.resolve(detail)),
}))

describe('restore', () => {
  beforeEach(() => sessionStorage.clear())
  it('restores topic from session after learning', async () => {
    sessionStorage.setItem('castle3d:restoreTopic', '1')
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/learning/castle-3d', component: { template: '<div />' } }] })
    await router.push('/learning/castle-3d'); await router.isReady()
    const wrapper = mount(CastleKnowledgePanel, {
      props: { open: false, subject: '', tower: null, windows: [] },
      global: { plugins: [router, createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('分数')
    expect(sessionStorage.getItem('castle3d:restoreTopic')).toBeNull()
  })
})
