/**
 * CastleTowerOverlay tests — bounded, keyboard-accessible tower labels.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { describe, expect, it } from 'vitest'
import zhCN from '@/i18n/locales/zh-CN'
import CastleTowerOverlay from '../CastleTowerOverlay.vue'
import type { CastleTowerLabel } from '../CastleTowerOverlay.vue'

const label: CastleTowerLabel = {
  id: 'math',
  screenX: 100,
  screenY: 250,
  name: '数学',
  icon: '📐',
  mastered: 4,
  total: 10,
  selected: false,
}

function mountOverlay(labels: CastleTowerLabel[] = [label]) {
  return mount(CastleTowerOverlay, {
    props: { labels },
    global: {
      plugins: [
        createI18n({
          legacy: false,
          locale: 'zh-CN',
          messages: { 'zh-CN': zhCN },
        }),
      ],
    },
  })
}

describe('CastleTowerOverlay', () => {
  it('renders tower buttons with localized names and progress', () => {
    const wrapper = mountOverlay()
    const button = wrapper.get('[data-test="castle-tower-label"]')
    expect(button.text()).toContain('数学')
    expect(button.text()).toContain('4/10')
    expect(button.attributes('aria-label')).toBe(
      '数学塔，已掌握 4 个，共 10 个',
    )
  })

  it('emits select for keyboard-accessible tower labels', async () => {
    const wrapper = mountOverlay()
    await wrapper.get('[data-test="castle-tower-label"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['math'])
  })

  it('positions bottom-anchored pills at the projected screen point', () => {
    const wrapper = mountOverlay([{ ...label, selected: true }])
    const button = wrapper.get('[data-test="castle-tower-label"]')
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('style')).toContain('left: 100px')
    expect(button.attributes('style')).toContain('top: 250px')
    expect(button.attributes('style')).toContain('width: 120px')
    expect(button.classes()).toContain('castle-tower-label--selected')
    expect(button.attributes('aria-pressed')).toBe('true')
  })

  it('keeps every tower as a native button reachable by keyboard', () => {
    const wrapper = mountOverlay([
      label,
      { ...label, id: 'science', name: '科学', selected: true },
    ])
    const buttons = wrapper.findAll('[data-test="castle-tower-label"]')
    expect(buttons).toHaveLength(2)
    buttons.forEach((button) => {
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.attributes('type')).toBe('button')
      expect(button.attributes('tabindex')).toBeUndefined()
    })
  })

  it('matches the 120x44 collision box with full names on two lines', () => {
    const wrapper = mountOverlay([{ ...label, name: '超长学科名称'.repeat(6) }])
    const button = wrapper.get('[data-test="castle-tower-label"]')
    const name = button.get('.castle-tower-label__name')
    // The overlay's fixed width must match the projection collision box.
    expect(button.attributes('style')).toContain('width: 120px')
    expect(name.text()).toBe('超长学科名称'.repeat(6))

    // CSS contract lives in the component file; assert declarations by
    // selector rather than DOM computed styles (happy-dom does not apply
    // scoped SFC styles).
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/learning/castle3d/CastleTowerOverlay.vue'),
      'utf8',
    )
    const pillRule = source.match(/\.castle-tower-label\s*\{([^}]*)\}/)?.[1] ?? ''
    const nameRule = source.match(/\.castle-tower-label__name\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(pillRule).toContain('box-sizing: border-box')
    expect(pillRule).toContain('min-height: 44px')
    expect(pillRule).toContain('max-width: 160px')
    expect(pillRule).toContain('overflow: hidden')
    expect(pillRule).toContain('transform: translate(-50%, -100%)')
    expect(nameRule).toContain('white-space: normal')
    expect(nameRule).toContain('-webkit-line-clamp: 2')
    expect(nameRule).not.toContain('text-overflow: ellipsis')
    expect(pillRule).toContain('line-height: 1.15')
  })
})
