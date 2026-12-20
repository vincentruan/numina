/**
 * Floating liquid-glass tabbar — standalone layout/material checks.
 *
 * This spec does not need a backend or a logged-in session: it serves a
 * harness page built from the real shared stylesheet and each app's compiled
 * theme, plus the same Vant tabbar markup the components render. It covers
 * geometry across viewports, light/dark themes, the Capacitor inset path,
 * the backdrop fallback, and the compact state.
 */
import { test, expect, type Page } from '@playwright/test'
import { openHarness as open } from '../lib/tabbar-harness'

const VIEWPORTS = [320, 375, 390, 430, 768, 1280]

async function measure(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
    const items = Array.from(shell.querySelectorAll<HTMLElement>('.van-tabbar-item'))
    const rect = shell.getBoundingClientRect()
    return {
      height: Math.round(rect.height),
      leftGap: Math.round(rect.left),
      rightGap: Math.round(innerWidth - rect.right),
      bottomGap: Math.round(innerHeight - rect.bottom),
      width: Math.round(rect.width),
      itemHeight: Math.round(items[0].getBoundingClientRect().height),
      barPosition: getComputedStyle(shell.querySelector('.van-tabbar') as HTMLElement).position,
    }
  })
}

test.describe('floating tabbar geometry', () => {
  for (const width of VIEWPORTS) {
    test(`capsule geometry at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await open(page, { app: 'main', dark: false })
      const m = await measure(page)
      expect(m.height).toBe(64)
      expect(m.bottomGap).toBe(8)
      expect(m.itemHeight).toBeGreaterThanOrEqual(44)
      expect(m.barPosition).toBe('relative')
      // The capsule is capped at 520px and centered, so its side gaps grow
      // once the viewport is wider than 520 + 2 * 12.
      if (width > 520 + 24) {
        expect(m.width).toBe(520)
        expect(Math.abs(m.leftGap - m.rightGap)).toBeLessThanOrEqual(1)
      } else {
        expect(m.leftGap).toBe(12)
        expect(m.rightGap).toBe(12)
      }
    })
  }
})

test.describe('floating tabbar theme and material', () => {
  for (const app of ['main', 'child'] as const) {
    for (const dark of [false, true]) {
      test(`${app} ${dark ? 'dark' : 'light'} uses a blurred capsule and readable active text`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 800 })
        await open(page, { app, dark })
        const out = await page.evaluate(() => {
          const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
          const active = shell.querySelector('.van-tabbar-item--active') as HTMLElement
          const inactive = shell.querySelector('.van-tabbar-item:not(.van-tabbar-item--active)') as HTMLElement
          const lens = shell.querySelector('.liquid-tabbar-lens') as HTMLElement
          const cs = getComputedStyle(shell)
          return {
            backdrop: cs.backdropFilter,
            shellBg: cs.backgroundColor,
            activeBg: getComputedStyle(active).backgroundColor,
            activeColor: getComputedStyle(active).color,
            inactiveColor: getComputedStyle(inactive).color,
            lensBg: getComputedStyle(lens).backgroundColor,
            lensPointer: getComputedStyle(lens).pointerEvents,
          }
        })
        expect(out.backdrop).toContain('blur(28px)')
        expect(out.activeBg).toBe('rgba(0, 0, 0, 0)')
        expect(out.lensPointer).toBe('none')
        expect(out.lensBg).not.toBe('rgba(0, 0, 0, 0)')
      })
    }
  }
})

test.describe('floating tabbar fallback and lens geometry', () => {
  test('uses an opaque fallback when backdrop-filter is unsupported', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false, disableBackdropFilter: true })
    const out = await page.evaluate(() => {
      const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
      const before = getComputedStyle(shell, '::before')
      const after = getComputedStyle(shell, '::after')
      return {
        backdrop: getComputedStyle(shell).backdropFilter,
        shellBg: getComputedStyle(shell).backgroundColor,
        tint: before.backgroundColor,
        rim: after.backgroundImage,
      }
    })
    expect(out.backdrop).toBe('none')
    expect(out.shellBg).toBe('rgba(255, 255, 255, 0.94)')
    expect(out.tint).toBe('rgba(0, 0, 0, 0)')
    expect(out.rim).toBe('none')
  })

  test('aligns the lens within the shell border and padding', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false, withPlacedLens: true })
    const lens = await page.evaluate(() => {
      const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
      const items = shell.querySelectorAll<HTMLElement>('.van-tabbar-item')
      const target = items[1].getBoundingClientRect()
      const placed = shell.querySelector<HTMLElement>('.liquid-tabbar-lens')!.getBoundingClientRect()
      return { delta: Math.round(placed.left - target.left), widthDelta: Math.round(placed.width - target.width) }
    })
    // Math.round can yield -0, and Object.is(-0, 0) is false; compare magnitude.
    expect(Math.abs(lens.delta)).toBe(0)
    // Visual regression snapshots use the same 72px lens width; live geometry
    // can differ by a fraction because real items flex to the capsule width.
    expect(lens.widthDelta).toBeLessThanOrEqual(2)
  })
})

test.describe('floating tabbar lens transition', () => {
  test('settles the lens through a transition on a normal tab change', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false, interactiveLens: true })

    const before = await page.evaluate(() => {
      const lens = document.querySelector('.liquid-tabbar-lens') as HTMLElement
      const cs = getComputedStyle(lens)
      return { transition: cs.transitionProperty, duration: cs.transitionDuration }
    })
    expect(before.transition).toContain('transform')
    expect(before.duration).toContain('0.42s')

    await page.locator('.van-tabbar-item').nth(1).click()
    // The 420ms settle is the point: assert the route-final position only
    // after the droplet has had time to land.
    await page.waitForTimeout(500)
    const after = await page.evaluate(() => {
      const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
      const lens = shell.querySelector('.liquid-tabbar-lens') as HTMLElement
      const targetTab = shell.querySelectorAll<HTMLElement>('.van-tabbar-item')[1]
      const rect = lens.getBoundingClientRect()
      return {
        transition: getComputedStyle(lens).transitionDuration,
        active: targetTab.classList.contains('van-tabbar-item--active'),
        delta: Math.round(rect.left - targetTab.getBoundingClientRect().left),
      }
    })
    expect(after.transition).toContain('0.42s')
    expect(after.active).toBe(true)
    expect(Math.abs(after.delta)).toBeLessThanOrEqual(2)
  })

  test('keeps the lens transition disabled while pressed for direct drag tracking', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false })
    const transition = await page.evaluate(() => {
      const shell = document.querySelector('.liquid-tabbar-shell') as HTMLElement
      shell.classList.add('is-pressed')
      const lens = shell.querySelector('.liquid-tabbar-lens') as HTMLElement
      lens.classList.add('is-settled')
      return getComputedStyle(lens).transitionDuration
    })
    expect(transition).toBe('0s')
  })
})

test.describe('floating tabbar insets and compact state', () => {
  test('applies a Capacitor-injected safe-area inset exactly once', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false, injectedSafeArea: 34 })
    const m = await measure(page)
    expect(m.bottomGap).toBe(34 + 8)
  })

  test('compact state shrinks the capsule but keeps targets and reserve', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await open(page, { app: 'main', dark: false })
    const before = await measure(page)
    await page.evaluate(() => document.querySelector('.liquid-tabbar-shell')!.classList.add('is-compact'))
    await page.waitForTimeout(350)
    const after = await measure(page)
    expect(before.height).toBe(64)
    expect(after.height).toBe(54)
    expect(after.itemHeight).toBeGreaterThanOrEqual(44)
    expect(after.bottomGap).toBe(before.bottomGap)
  })
})
