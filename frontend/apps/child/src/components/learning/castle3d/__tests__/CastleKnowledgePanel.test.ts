import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/locales/zh-CN'
import CastleKnowledgePanel from '@/components/learning/castle3d/CastleKnowledgePanel.vue'

const indexRows = [
  { id: '1', subject: 'mathematics', domain: 'fractions', name: 'Fractions', name_zh: '分数', age_group: '7-9' },
  { id: '2', subject: 'mathematics', domain: 'fractions', name: 'Equivalent fractions', name_zh: '等值分数', age_group: '7-9' },
]
const progressRows = [
  { id: 'p1', child_id: 'c1', topic_id: '1', mastery_level: 'mastered', mastery_score: 0.9, completed_via: null, attempts: 2, xp_earned: 5, last_practice_at: null, first_mastered_at: null, stability: null, next_review_at: null, ability_dimensions_score: null, subject: 'mathematics', domain: 'fractions', age_group: '7-9' },
]
const detail = {
  id: '1', topic_key: 'fractions', topic_type: 'concept', subject: 'mathematics', domain: 'fractions',
  name: 'Fractions', name_zh: '分数', description: 'Part of a whole', description_zh: '整体的一部分',
  age_range_start: null, age_range_end: null, age_group: '7-9', centrality: 0.8, evidence: [], evidence_zh: [],
  assessment_prompt: null, assessment_prompt_zh: null, standards: [], ability_dimensions: null, deprecated: false,
  source_taxonomy: 'test', curriculum_standards: null,
}
const graph = { topic: detail, prerequisites: [], dependents: [] }

vi.mock('@/api/learning', () => ({
  getTopicIndex: vi.fn(),
  getMyLearningMap: vi.fn(),
  getTopicGraph: vi.fn(),
  getTopicDetail: vi.fn(),
}))

describe('CastleKnowledgePanel', () => {
  beforeEach(async () => {
    const api = await import('@/api/learning')
    vi.mocked(api.getTopicIndex).mockResolvedValue(indexRows)
    vi.mocked(api.getMyLearningMap).mockResolvedValue(progressRows)
    vi.mocked(api.getTopicGraph).mockResolvedValue(graph)
    vi.mocked(api.getTopicDetail).mockResolvedValue(detail)
  })

  it('shows real subject data, expands domains and enters learning', async () => {
    const wrapper = mount(CastleKnowledgePanel, {
      props: {
        open: true,
        subject: 'mathematics',
        tower: { subject: 'mathematics', mastered_count: 1, learning_count: 1, review_due_count: 0, total_count: 2, floors: [{ domain: 'fractions', mastered_count: 1, learning_count: 1, review_due_count: 0, total_count: 2 }] },
        windows: [],
      },
      global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('数学')
    expect(wrapper.text()).toContain('分数')
    expect(wrapper.text()).toContain('等值分数')
    await wrapper.find('[data-test="castle-knowledge-topic"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('整体的一部分')
    await wrapper.find('[data-test="castle-knowledge-start"]').trigger('click')
    expect(wrapper.emitted('start-topic')?.[0]).toEqual(['1', 'review'])
  })
})
