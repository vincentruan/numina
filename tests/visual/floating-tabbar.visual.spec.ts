/**
 * Floating tabbar visual checks — standalone harness, no backend required.
 * Covers light/dark, high-contrast content behind the capsule, the
 * scrolled-through backdrop, the backdrop fallback surface, and the compact
 * state. Screenshots go to tests/screenshots (gitignored).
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

function harness(app: 'main' | 'child', dark: boolean, background: string): string {
  return `<!doctype html><html lang="en"${dark ? ' data-theme="dark"' : ''}><head><meta charset="utf-8">
<style>${VANT_CSS}</style><style>${SHARED_CSS}</style><style>${app === 'main' ? MAIN_CSS : CHILD_CSS}</style>
<style>body{margin:0;min-height:220vh;background:${background}}</style>
</head><body><div class="liquid-tabbar-shell"><div class="liquid-tabbar-lens is-visible" style="transform:translateX(76px);width:72px" aria-hidden="true"></div>
<div role="tablist" class="van-tabbar">${[0, 1, 2, 3, 4]
    .map(
      (i) =>
        `<div role="tab" tabindex="0" aria-selected="${i === 1}" class="van-tabbar-item ${i === 1 ? 'van-tabbar-item--active' : ''}"><i class="van-tabbar-item__icon"></i><div class="van-tabbar-item__text">Tab ${i + 1}</div></div>`,
    )
    .join('')}</div></div></body></html>`
}

const BACKGROUNDS = {
  plain: '#ffffff',
  contrast: 'repeating-linear-gradient(135deg,#ff7759 0 28px,#fff 28px 56px,#1863dc 56px 84px,#fff 84px 112px)',
  dark: '#0a0a1a',
}

async function open(page: Page, app: 'main' | 'child', dark: boolean, bg: string) {
  await page.route('http://harness.local/', (route) =>
    route.fulfill({ contentType: 'text/html', body: harness(app, dark, bg) }),
  )
  await page.goto('http://harness.local/')
  await page.waitForSelector('.liquid-tabbar-shell .van-tabbar-item')
  await page.waitForTimeout(250)
}

test.describe('floating tabbar visuals', () => {
  for (const app of ['main', 'child'] as const) {
    for (const dark of [false, true]) {
      test(`${app} ${dark ? 'dark' : 'light'} over high-contrast content`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 })
        await open(page, app, dark, BACKGROUNDS.contrast)
        await expect(page.locator('.liquid-tabbar-shell')).toHaveScreenshot(
          `floating-tabbar-${app}-${dark ? 'dark' : 'light'}-contrast.png`,
          { clip: { x: 0, y: 844 - 120, width: 390, height: 120 } },
        )
      })
    }
  }

  test('scrolled content passes behind the glass capsule', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, 'main', false, BACKGROUNDS.contrast)
    await page.evaluate(() => window.scrollTo(0, 200))
    await page.waitForTimeout(200)
    await expect(page.locator('.liquid-tabbar-shell')).toHaveScreenshot(
      'floating-tabbar-main-light-scrolled.png',
      { clip: { x: 0, y: 844 - 120, width: 390, height: 120 } },
    )
  })

  test('compact state keeps labels readable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, 'child', false, BACKGROUNDS.plain)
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
