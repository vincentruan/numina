import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import OceanNodeOverlay from '../OceanNodeOverlay.vue'

describe('OceanNodeOverlay', () => {
  it('renders only given labels as 44px buttons with localized text', async () => {
    const wrapper = mount(OceanNodeOverlay, {
      props: {
        labels: [{
          id: 'math', screenX: 120, screenY: 300, displayName: '数学',
          icon: '📐', masteredCount: 2, topicCount: 5, selected: false,
        }],
      },
    })
    const button = wrapper.get('[data-test="ocean-overlay-label"]')
    expect(button.text()).toContain('数学')
    expect(button.text()).toContain('2/5')
    expect(button.attributes('aria-label')).toContain('数学')
    expect(button.attributes('style')).toContain('120px')
  })

  it('emits select when a label is activated by keyboard click', async () => {
    const wrapper = mount(OceanNodeOverlay, {
      props: {
        labels: [{
          id: 'math', screenX: 120, screenY: 300, displayName: '数学',
          icon: '📐', masteredCount: 2, topicCount: 5, selected: false,
        }],
      },
    })
    await wrapper.get('[data-test="ocean-overlay-label"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['math'])
  })

  it('bounds a long label to the projected pill width without a dead aria label', () => {
    const wrapper = mount(OceanNodeOverlay, {
      props: {
        labels: [{
          id: 'long', screenX: 120, screenY: 300, displayName: '超长学科名称'.repeat(6),
          icon: '📐', masteredCount: 2, topicCount: 5, selected: false,
        }],
      },
    })
    const button = wrapper.get('[data-test="ocean-overlay-label"]')
    expect(button.attributes('style')).toContain('120px')
    expect(wrapper.get('.ocean-node-overlay').attributes('aria-label')).toBeUndefined()

    // Inline width is content-box unless border-box is set; padding/border
    // would otherwise make the rendered pill ~142px, breaking projection.
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/learning/ocean3d/OceanNodeOverlay.vue'),
      'utf8',
    )
    expect(source).toMatch(/\.ocean-node-label\s*\{[^}]*box-sizing:\s*border-box/s)
  })

  it('wraps long names instead of truncating them', () => {
    const wrapper = mount(OceanNodeOverlay, {
      props: {
        labels: [{
          id: 'long', screenX: 120, screenY: 300, displayName: '超长学科名称'.repeat(6),
          icon: '📐', masteredCount: 2, topicCount: 5, selected: false,
        }],
      },
    })
    expect(wrapper.get('.ocean-node-label__name').text()).toBe('超长学科名称'.repeat(6))
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/learning/ocean3d/OceanNodeOverlay.vue'),
      'utf8',
    )
    expect(source).toMatch(/\.ocean-node-label__name\s*\{[^}]*white-space:\s*normal/s)
    expect(source).toMatch(/\.ocean-node-label__name\s*\{[^}]*-webkit-line-clamp:\s*2/s)
  })
})
