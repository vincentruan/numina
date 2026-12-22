import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { nextTick } from 'vue'
import type { TopicIndexRow } from '@/api/learning'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import AtlasSearch from './AtlasSearch.vue'

function row(overrides: Partial<TopicIndexRow> = {}): TopicIndexRow {
  return {
    id: 't1',
    subject: 'mathematics',
    domain: 'fractions',
    name: 'Fractions',
    name_zh: '分数',
    age_group: '6-12',
    ...overrides,
  }
}

function mountSearch(rows: TopicIndexRow[], props: Record<string, unknown> = {}) {
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': zhCN, 'en-US': enUS },
  })
  return mount(AtlasSearch, {
    props: { rows, ...props },
    global: { plugins: [i18n] },
  })
}

async function typeQuery(wrapper: ReturnType<typeof mountSearch>, value: string) {
  await wrapper.find('input').setValue(value)
  vi.advanceTimersByTime(150)
  await nextTick()
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('AtlasSearch', () => {
  it('returns only rows whose name_zh contains the query', async () => {
    const rows = [
      row({ id: 't1', name_zh: '分数', name: 'Fractions' }),
      row({ id: 't2', name_zh: '几何', name: 'Geometry', domain: 'geometry' }),
      row({ id: 't3', name_zh: '分数比较', name: 'Comparing Fractions' }),
      row({ id: 't4', name_zh: '整数', name: 'Integers', domain: 'integers' }),
    ]
    const wrapper = mountSearch(rows)

    await typeQuery(wrapper, '分数')

    const buttons = wrapper.findAll('.nka-search-result')
    expect(buttons).toHaveLength(2)
    const ids = buttons.map((b) => b.attributes('data-topic-id'))
    expect(ids).toEqual(expect.arrayContaining(['t1', 't3']))
    expect(ids).not.toContain('t2')
    expect(ids).not.toContain('t4')
  })

  it('matches the raw ampersand domain case-insensitively', async () => {
    const rows = [
      row({ id: 't1', domain: 'Grammar & Writing', name_zh: '语法写作' }),
      row({ id: 't2', domain: 'Reading', name_zh: '阅读' }),
    ]
    const wrapper = mountSearch(rows)

    await typeQuery(wrapper, 'Grammar &')

    const buttons = wrapper.findAll('.nka-search-result')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].attributes('data-topic-id')).toBe('t1')
  })

  it('shows the display name and localized subject/domain subtitle', async () => {
    const wrapper = mountSearch([row({ id: 't1', subject: 'mathematics', domain: 'fractions', name_zh: '分数' })])
    await typeQuery(wrapper, '分数')

    const button = wrapper.find('.nka-search-result')
    expect(button.find('.nka-search-result-name').text()).toBe('分数')
    expect(button.find('.nka-search-result-subtitle').text()).toBe('数学 · 分数')
  })

  it('emits the whole row when a result is clicked', async () => {
    const target = row({ id: 't9', name_zh: '分数' })
    const wrapper = mountSearch([target, row({ id: 't2', name_zh: '几何', domain: 'geometry' })])
    await typeQuery(wrapper, '分数')

    await wrapper.find('.nka-search-result').trigger('click')

    expect(wrapper.emitted('pick')).toBeTruthy()
    expect(wrapper.emitted('pick')![0]).toEqual([target])
  })

  it('emits the first row on Enter', async () => {
    const rows = [
      row({ id: 't1', name_zh: '分数' }),
      row({ id: 't2', name_zh: '分数比较' }),
    ]
    const wrapper = mountSearch(rows)
    await typeQuery(wrapper, '分数')

    await wrapper.find('input').trigger('keydown.enter')

    expect(wrapper.emitted('pick')).toBeTruthy()
    expect(wrapper.emitted('pick')![0]).toEqual([rows[0]])
  })

  it('shows no result buttons and emits nothing on an empty query', async () => {
    const wrapper = mountSearch([row({ name_zh: '分数' })])

    expect(wrapper.findAll('.nka-search-result')).toHaveLength(0)
    expect(wrapper.emitted('pick')).toBeUndefined()

    // Typing then clearing returns to the empty state.
    await typeQuery(wrapper, '分数')
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(1)
    await typeQuery(wrapper, '')
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(0)
  })

  it('renders at most 20 buttons when more than 20 rows match', async () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      row({ id: `t${i}`, name_zh: `知识点 ${i}` }),
    )
    const wrapper = mountSearch(rows)

    await typeQuery(wrapper, '知识点')

    expect(wrapper.findAll('.nka-search-result')).toHaveLength(20)
  })

  it('does not emit pick when Enter is pressed before the debounce settles', async () => {
    const wrapper = mountSearch([row({ id: 't1', name_zh: '分数' })])

    await wrapper.find('input').setValue('分数')
    // Deliberately do NOT advance the debounce timer: the panel is still empty
    // or stale, so Enter must not navigate to a result the child never saw.
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(0)
    await wrapper.find('input').trigger('keydown.enter')

    expect(wrapper.emitted('pick')).toBeUndefined()
  })

  it('shows no results before the debounce settles and results after', async () => {
    const wrapper = mountSearch([row({ id: 't1', name_zh: '分数' })])

    await wrapper.find('input').setValue('分数')
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(0)
    expect(wrapper.find('.nka-search-empty').exists()).toBe(false)

    vi.advanceTimersByTime(150)
    await nextTick()
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(1)
  })

  it('collapses rapid keystrokes into a single debounce timer', async () => {
    const rows = [
      row({ id: 't1', name_zh: '分数' }),
      row({ id: 't2', name_zh: '几何', domain: 'geometry' }),
    ]
    const wrapper = mountSearch(rows)

    await wrapper.find('input').setValue('分数')
    await wrapper.find('input').setValue('不存在的查询')
    vi.advanceTimersByTime(150)
    await nextTick()

    // Only the last keystroke resolves; the superseded '分数' timer is dropped.
    expect(wrapper.findAll('.nka-search-result')).toHaveLength(0)
    expect(wrapper.find('.nka-search-empty').exists()).toBe(true)
  })

  it('matches the English name field case-insensitively', async () => {
    const rows = [
      row({ id: 't1', name: 'Fractions', name_zh: null }),
      row({ id: 't2', name: 'Geometry', name_zh: null, domain: 'geometry' }),
    ]
    const wrapper = mountSearch(rows)

    await typeQuery(wrapper, 'fRACtiOns')

    const buttons = wrapper.findAll('.nka-search-result')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].attributes('data-topic-id')).toBe('t1')
  })

  it('matches the subject field', async () => {
    const rows = [
      row({ id: 't1', name: 'Fractions', name_zh: null, subject: 'mathematics' }),
      row({ id: 't2', name: 'Geometry', name_zh: null, subject: 'mathematics', domain: 'geometry' }),
      row({ id: 't3', name: 'Reading', name_zh: null, subject: 'chinese', domain: 'reading' }),
    ]
    const wrapper = mountSearch(rows)

    await typeQuery(wrapper, 'MATHematics')

    const ids = wrapper.findAll('.nka-search-result').map((b) => b.attributes('data-topic-id'))
    expect(ids).toEqual(['t1', 't2'])
  })

  it('inherits dark-mode ink/paper/accent so the panel is not light cream', () => {
    // The panel only reads tokens (with light fallbacks) from atlas.css. In dark
    // mode those three must be redefined or the search field stays light cream
    // with dark ink on a warm dark page.
    const css = readFileSync(resolve(__dirname, './atlas.css'), 'utf8')
    const dark = /\[data-theme="dark"\] \.nka-root\s*\{([\s\S]*?)\}/.exec(css)![1]
    expect(dark).toMatch(/--nka-ink:\s*#f0ece0/)
    expect(dark).toMatch(/--nka-paper:\s*#152828/)
    expect(dark).toMatch(/--nka-accent:\s*#e8b94a/)
    // The search panel is a sibling of .nka-root, so those declarations never
    // reach it: it needs the same three on its own dark rule.
    const search = /\[data-theme="dark"\] \.nka-search\s*\{([\s\S]*?)\}/.exec(css)
    expect(search).not.toBeNull()
    expect(search![1]).toMatch(/--nka-ink:\s*#f0ece0/)
    expect(search![1]).toMatch(/--nka-paper:\s*#152828/)
    expect(search![1]).toMatch(/--nka-accent:\s*#e8b94a/)
  })

  it('renders rows with null display names without crashing', async () => {
    const wrapper = mountSearch([
      row({ id: 't9', name: null, name_zh: null, domain: 'integers' }),
    ])

    await typeQuery(wrapper, 'integers')

    const button = wrapper.find('.nka-search-result')
    expect(button.exists()).toBe(true)
    expect(button.find('.nka-search-result-name').text()).toBe('t9')
    expect(button.find('.nka-search-result-subtitle').text()).not.toBe('')
  })
})
