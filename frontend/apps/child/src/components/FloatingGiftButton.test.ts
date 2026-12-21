import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import FloatingGiftButton from './FloatingGiftButton.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  messages: { 'zh-CN': { ledger: { giftFabLabel: 'gift' } } },
})

function pointerEvent(type: string, id = 1, x = 100, y = 100): PointerEvent {
  return new PointerEvent(type, {
    pointerId: id,
    isPrimary: true,
    clientX: x,
    clientY: y,
    bubbles: true,
  })
}

describe('FloatingGiftButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('emits activate on tap', async () => {
    const wrapper = mount(FloatingGiftButton, { global: { plugins: [i18n] } })
    await wrapper.trigger('pointerdown', pointerEvent('pointerdown'))
    await wrapper.trigger('pointerup', pointerEvent('pointerup'))
    await wrapper.trigger('click')

    expect(wrapper.emitted('activate')).toHaveLength(1)
  })

  it('hides itself after a long press without emitting activate', async () => {
    const wrapper = mount(FloatingGiftButton, { global: { plugins: [i18n] } })
    await wrapper.trigger('pointerdown', pointerEvent('pointerdown'))
    vi.advanceTimersByTime(500)
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.floating-gift').exists()).toBe(false)

    await wrapper.trigger('pointerup', pointerEvent('pointerup'))
    await wrapper.trigger('click')
    expect(wrapper.emitted('activate')).toBeUndefined()
  })

  it('drags instead of hiding or activating when the pointer moves', async () => {
    const wrapper = mount(FloatingGiftButton, { global: { plugins: [i18n] } })
    await wrapper.trigger('pointerdown', pointerEvent('pointerdown'))
    await wrapper.trigger('pointermove', pointerEvent('pointermove', 1, 160, 100))
    vi.advanceTimersByTime(500)
    await wrapper.trigger('pointerup', pointerEvent('pointerup'))
    await wrapper.trigger('click')

    expect(wrapper.find('.floating-gift').exists()).toBe(true)
    expect(wrapper.emitted('activate')).toBeUndefined()
    expect((wrapper.find('.floating-gift').element as HTMLElement).style.transform).toContain('translate3d(')
  })
})
