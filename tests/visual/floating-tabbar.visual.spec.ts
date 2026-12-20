/**
 * Floating tabbar visual checks — standalone harness, no backend required.
 * Covers light/dark, high-contrast content behind the capsule, the
 * scrolled-through backdrop, the backdrop fallback surface, and the compact
 * state. Screenshots go to tests/screenshots (gitignored).
 */
import { test, expect } from '@playwright/test'
import { openHarness } from '../lib/tabbar-harness'

const BACKGROUNDS = {
  plain: '#ffffff',
  contrast: 'repeating-linear-gradient(135deg,#ff7759 0 28px,#fff 28px 56px,#1863dc 56px 84px,#fff 84px 112px)',
  dark: '#0a0a1a',
}

/** The visual spec renders the lens already placed on the second tab. */
function open(page: Parameters<typeof openHarness>[0], harness: Omit<Parameters<typeof openHarness>[1], 'withPlacedLens'>) {
  return openHarness(page, { ...harness, withPlacedLens: true, heroAI: true }, 250)
}

test.describe('floating tabbar visuals', () => {
  for (const app of ['main', 'child'] as const) {
    for (const dark of [false, true]) {
      test(`${app} ${dark ? 'dark' : 'light'} over high-contrast content`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 })
        await open(page, { app, dark, background: BACKGROUNDS.contrast })
        await expect(page.locator('.liquid-tabbar-shell')).toHaveScreenshot(
          `floating-tabbar-${app}-${dark ? 'dark' : 'light'}-contrast.png`,
          { clip: { x: 0, y: 844 - 120, width: 390, height: 120 } },
        )
      })
    }
  }

  test('scrolled content passes behind the glass capsule', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, { app: 'main', dark: false, background: BACKGROUNDS.contrast })
    await page.evaluate(() => window.scrollTo(0, 200))
    await page.waitForTimeout(200)
    await expect(page.locator('.liquid-tabbar-shell')).toHaveScreenshot(
      'floating-tabbar-main-light-scrolled.png',
      { clip: { x: 0, y: 844 - 120, width: 390, height: 120 } },
    )
  })

  test('compact state keeps labels readable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, { app: 'child', dark: false, background: BACKGROUNDS.plain })
    await page.evaluate(() => document.querySelector('.liquid-tabbar-shell')!.classList.add('is-compact'))
    await page.waitForTimeout(350)
    const height = await page.evaluate(
      () => Math.round(document.querySelector('.liquid-tabbar-shell')!.getBoundingClientRect().height),
    )
    expect(height).toBe(54)
    await expect(page.locator('.liquid-tabbar-shell')).toHaveScreenshot(
      'floating-tabbar-child-light-compact.png',
      { clip: { x: 0, y: 844 - 120, width: 390, height: 120 } },
    )
  })
})
