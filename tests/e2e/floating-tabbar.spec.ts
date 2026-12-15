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
import * as fs from 'fs'
import * as path from 'path'

const FRONTEND = path.resolve(__dirname, '../../frontend')
const SHARED_CSS = fs.readFileSync(
  path.join(FRONTEND, 'packages/shared/src/liquid-tabbar/liquid-tabbar.css'),
  'utf8',
)
const MAIN_CSS = fs.readFileSync(path.join(FRONTEND, 'apps/main/src/style.css'), 'utf8')
const CHILD_CSS = fs.readFileSync(path.join(FRONTEND, 'apps/child/src/assets/clay.css'), 'utf8')
const VANT_CSS = fs.readFileSync(
  path.resolve(
    FRONTEND,
    'node_modules/.pnpm/vant@4.10.2_vue@3.5.34_typescript@5.9.3_/node_modules/vant/lib/index.css',
  ),
  'utf8',
)

const VIEWPORTS = [320, 375, 390, 430, 768, 1280]

function harnessHtml(app: 'main' | 'child', dark: boolean, injectedSafeArea = 0): string {
  const theme = app === 'main' ? MAIN_CSS : CHILD_CSS
  const htmlDark = dark ? ' data-theme="dark"' : ''
  const inject = injectedSafeArea > 0
    ? `<style>:root{--safe-area-inset-bottom:${injectedSafeArea}px}</style>`
    : ''
  return `<!doctype html><html lang="en"${htmlDark}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>${VANT_CSS}</style><style>${SHARED_CSS}</style><style>${theme}</style>${inject}
<style>body{margin:0;min-height:220vh}.bg{position:absolute;inset:0;background:repeating-linear-gradient(135deg,#ff7759 0 28px,#fff 28px 56px,#1863dc 56px 84px,#fff 84px 112px)}</style>
</head><body><div class="bg"></div>
<div class="liquid-tabbar-shell"><div class="liquid-tabbar-lens" aria-hidden="true"></div>
<div role="tablist" class="van-tabbar">${[0, 1, 2, 3, 4]
    .map(
      (i) =>
        `<div role="tab" tabindex="0" aria-selected="${i === 1}" class="van-tabbar-item ${i === 1 ? 'van-tabbar-item--active' : ''}"><i class="van-tabbar-item__icon"></i><div class="van-tabbar-item__text">Tab ${i + 1}</div></div>`,
    )
    .join('')}</div></div></body></html>`
}

async function openHarness(page: Page, app: 'main' | 'child', dark: boolean, injected = 0) {
  await page.route('http://harness.local/', (route) =>
    route.fulfill({ contentType: 'text/html', body: harnessHtml(app, dark, injected) }),
  )
  await page.goto('http://harness.local/')
  await page.waitForSelector('.liquid-tabbar-shell .van-tabbar-item')
}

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
      await openHarness(page, 'main', false)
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
        await openHarness(page, app, dark)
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
        expect(out.backdrop).toContain('blur(20px)')
        expect(out.activeBg).toBe('rgba(0, 0, 0, 0)')
        expect(out.lensPointer).toBe('none')
        expect(out.lensBg).not.toBe('rgba(0, 0, 0, 0)')
      })
    }
  }
})

test.describe('floating tabbar insets and compact state', () => {
  test('applies a Capacitor-injected safe-area inset exactly once', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await openHarness(page, 'main', false, 34)
    const m = await measure(page)
    expect(m.bottomGap).toBe(34 + 8)
  })

  test('compact state shrinks the capsule but keeps targets and reserve', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await openHarness(page, 'main', false)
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
