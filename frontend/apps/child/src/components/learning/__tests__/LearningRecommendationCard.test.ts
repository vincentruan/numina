/** Regression: recommendation cards must not leak taxonomy slugs into zh UI. */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import LearningRecommendationCard from '../LearningRecommendationCard.vue'

function mountCard(locale: 'zh-CN' | 'en-US') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  })
  return mount(LearningRecommendationCard, {
    props: {
      topic: {
        id: 't1',
        topic_key: 'fractions',
        topic_type: 'knowledge',
        subject: 'mathematics',
        domain: 'Fractions',
        name: 'Fractions',
        name_zh: '分数',
        description: '',
        description_zh: null,
        age_range_start: null,
        age_range_end: null,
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
      },
      zone: '',
    },
    global: {
      plugins: [
        router,
        createI18n({
          legacy: false,
          locale,
          messages: { 'zh-CN': zhCN, 'en-US': enUS },
        }),
      ],
    },
  })
}

describe('LearningRecommendationCard', () => {
  it('uses the localized subject label in Chinese', () => {
    const wrapper = mountCard('zh-CN')
    expect(wrapper.find('.rec-subject').text()).toBe('数学')
  })

  it('uses the localized subject label in English', () => {
    const wrapper = mountCard('en-US')
    expect(wrapper.find('.rec-subject').text()).toBe('Math')
  })
})
