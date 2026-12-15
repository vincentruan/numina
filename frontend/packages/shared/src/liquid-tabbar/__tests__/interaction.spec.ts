import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createLiquidPointerInteraction } from '../interaction'

interface FakeItem {
  name: string
  element: HTMLElement
}

function makeItem(name: string, left: number, width = 80): FakeItem {
  const element = document.createElement('div')
  element.className = 'van-tabbar-item'
  element.dataset.name = name
  element.getBoundingClientRect = () =>
    ({ left, top: 0, right: left + width, bottom: 52, width, height: 52, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
  element.closest = (selector: string) => (selector === '.van-tabbar-item' ? element : null)
  return { name, element }
}

function pointerEvent(type: string, properties: Partial<PointerEvent> = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, {
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: 0,
    clientY: 0,
    ...properties,
  })
  return event
}

function setup(options: { reduced?: boolean; blocked?: boolean } = {}) {
  const items = ['a', 'b', 'c'].map((name, i) => makeItem(name, i * 80))
  const shell = document.createElement('div')
  for (const item of items) shell.appendChild(item.element)
  document.body.appendChild(shell)
  const onSelect = vi.fn()
  const onPreview = vi.fn()
  const phases: string[] = []
  let blocked = options.blocked ?? false
  const interaction = createLiquidPointerInteraction({
    getItems: () => items,
    findItem: (target) => {
      const el = target instanceof Element ? target.closest('.van-tabbar-item') : null
      return items.find((item) => item.element === el) ?? null
    },
    isInputBlocked: () => blocked,
    onSelect,
    onPreview,
    onPhaseChange: (phase) => phases.push(phase),
    isReducedMotion: () => options.reduced ?? false,
    thresholdPx: 8,
    settleMs: 10,
  })
  interaction.attach(shell)
  return {
    shell, items, interaction, onSelect, onPreview, phases,
    setBlocked: (next: boolean) => { blocked = next },
  }
}

describe('liquid tabbar pointer interaction', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('leaves a tap under threshold to Vant without capturing the pointer', () => {
    const { shell, items, interaction, onSelect } = setup()
    const capture = vi.spyOn(shell, 'setPointerCapture')
    shell.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 12, clientY: 22 }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
    expect(interaction.phase()).toBe('idle')
    expect(items[0].element).toBeTruthy()
  })

  it('drags horizontally, previews, and selects once on pointer-up', () => {
    const { shell, interaction, onSelect, onPreview, phases } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    expect(interaction.phase()).toBe('pressed')

    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 90, clientY: 22 }))
    expect(interaction.phase()).toBe('dragging')
    expect(onPreview).toHaveBeenLastCalledWith('b')
    expect(onSelect).not.toHaveBeenCalled()

    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 170, clientY: 22 }))
    expect(onPreview).toHaveBeenLastCalledWith('c')

    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 170, clientY: 22 }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('c')
    expect(phases).toContain('dragging')
    expect(phases).toContain('settle')
  })

  it('does not enter drag on vertical-dominant movement', () => {
    const { shell, interaction, onSelect } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    const capture = vi.spyOn(shell, 'setPointerCapture')
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 12, clientY: 60 }))
    expect(interaction.phase()).toBe('idle')
    expect(capture).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('ignores secondary pointers and multi-touch', () => {
    const { shell, interaction } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20, isPrimary: false }))
    expect(interaction.phase()).toBe('idle')
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20, pointerId: 2 }))
    // A second pointer while one is active is ignored.
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20, pointerId: 3 }))
    expect(interaction.phase()).toBe('pressed')
  })

  it('cancels on pointercancel with no navigation', () => {
    const { shell, interaction, onSelect } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    expect(interaction.phase()).toBe('dragging')
    shell.dispatchEvent(pointerEvent('pointercancel', { clientX: 100, clientY: 22 }))
    expect(interaction.phase()).toBe('idle')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('resets on lost pointer capture during a drag', () => {
    const { shell, interaction, onSelect } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 100, clientY: 22 }))
    expect(interaction.phase()).toBe('idle')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('settles immediately when reduced motion is preferred', () => {
    const { shell, interaction, onSelect } = setup({ reduced: true })
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 22 }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(interaction.phase()).toBe('idle')
  })

  it('does not arm a click-suppression window after Enter/Space', () => {
    const { shell, items, onSelect } = setup()
    items[1].element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    // A subsequent pointer tap must reach the item: the click is not swallowed.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    items[2].element.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
    expect(shell).toBeTruthy()
  })

  it('does not suppress the click that follows a normal tap', () => {
    const { shell } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 11, clientY: 20 }))
    const click = new Event('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
  })

  it('suppresses the synthetic click after a drag', () => {
    const { shell, onSelect } = setup()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 22 }))
    const click = new Event('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('a pointercancel mid-drag aborts without selecting', () => {
    const { shell, onSelect, interaction, items } = setup()
    const start = items[0].element
    start.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('pointercancel', { clientX: 100, clientY: 22 }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(interaction.phase()).toBe('idle')
  })

  it('a release outside the shell before the drag threshold ends the press', () => {
    const { shell, onSelect, interaction, items } = setup()
    const start = items[0].element
    start.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    // Horizontal move under threshold, then the pointer leaves the shell.
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 12, clientY: 20 }))
    expect(interaction.phase()).toBe('idle')
    // A later drag starts cleanly rather than being ignored.
    start.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 22 }))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('activates a tab once on Enter and once on Space', () => {
    const { shell, items, onSelect } = setup()
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    items[1].element.dispatchEvent(enter)
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenLastCalledWith('b')
    expect(enter.defaultPrevented).toBe(true)

    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    items[2].element.dispatchEvent(space)
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenLastCalledWith('c')
  })

  it('ignores Enter during IME composition and Space without composition', () => {
    const { items, onSelect } = setup()
    const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    Object.defineProperty(composing, 'isComposing', { value: true })
    items[1].element.dispatchEvent(composing)
    expect(onSelect).not.toHaveBeenCalled()
    expect(composing.defaultPrevented).toBe(false)
    items[1].element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('does not start a press or activate a key while an overlay owns input', () => {
    const { shell, items, interaction, onSelect, setBlocked } = setup()
    setBlocked(true)
    items[0].element.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    expect(interaction.phase()).toBe('idle')
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    expect(interaction.phase()).toBe('idle')
    items[1].element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('an aborted drag via lost capture settles to idle with no selection', () => {
    const { shell, items, interaction, onSelect, phases } = setup()
    items[0].element.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 100, clientY: 22 }))
    expect(phases).toEqual(['pressed', 'dragging', 'idle'])
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 22 }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('detaches its listeners on detach', () => {
    const { shell, interaction, onSelect } = setup()
    interaction.detach()
    const target = shell.querySelectorAll('.van-tabbar-item')[0]
    target.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 20 }))
    shell.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 22 }))
    shell.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 22 }))
    expect(onSelect).not.toHaveBeenCalled()
  })
})
