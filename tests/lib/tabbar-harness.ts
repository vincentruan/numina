/**
 * Standalone harness for the floating liquid-glass tabbar specs.
 *
 * Builds a page from the real shared stylesheet, each app's compiled theme,
 * and the Vant tabbar markup the components render, so the geometry/material
 * checks need no backend or logged-in session.
 */
import type { Page } from '@playwright/test'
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

export type HarnessApp = 'main' | 'child'

export interface HarnessOptions {
  app: HarnessApp
  dark: boolean
  /** Simulates the Capacitor-injected `--safe-area-inset-bottom` custom property. */
  injectedSafeArea?: number
  /** Page background; defaults to a scrolling high-contrast pattern. */
  background?: string
  /** Renders the lens already placed on tab 2. */
  withPlacedLens?: boolean
}

const DEFAULT_BACKGROUND =
  'repeating-linear-gradient(135deg,#ff7759 0 28px,#fff 28px 56px,#1863dc 56px 84px,#fff 84px 112px)'

export function harnessHtml(options: HarnessOptions): string {
  const theme = options.app === 'main' ? MAIN_CSS : CHILD_CSS
  const htmlDark = options.dark ? ' data-theme="dark"' : ''
  const injected = options.injectedSafeArea && options.injectedSafeArea > 0
    ? `<style>:root{--safe-area-inset-bottom:${options.injectedSafeArea}px}</style>`
    : ''
  const lens = options.withPlacedLens
    ? '<div class="liquid-tabbar-lens is-visible" style="transform:translateX(76px);width:72px" aria-hidden="true"></div>'
    : '<div class="liquid-tabbar-lens" aria-hidden="true"></div>'
  const items = [0, 1, 2, 3, 4]
    .map(
      (i) =>
        `<div role="tab" tabindex="0" aria-selected="${i === 1}" class="van-tabbar-item ${i === 1 ? 'van-tabbar-item--active' : ''}"><i class="van-tabbar-item__icon"></i><div class="van-tabbar-item__text">Tab ${i + 1}</div></div>`,
    )
    .join('')
  return `<!doctype html><html lang="en"${htmlDark}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>${VANT_CSS}</style><style>${SHARED_CSS}</style><style>${theme}</style>${injected}
<style>body{margin:0;min-height:220vh;background:${options.background ?? DEFAULT_BACKGROUND}}</style>
</head><body>
<div class="liquid-tabbar-shell">${lens}
<div role="tablist" class="van-tabbar">${items}</div></div></body></html>`
}

export async function openHarness(
  page: Page,
  options: HarnessOptions,
  settleMs = 0,
): Promise<void> {
  await page.route('http://harness.local/', (route) =>
    route.fulfill({ contentType: 'text/html', body: harnessHtml(options) }),
  )
  await page.goto('http://harness.local/')
  await page.waitForSelector('.liquid-tabbar-shell .van-tabbar-item')
  if (settleMs > 0) await page.waitForTimeout(settleMs)
}
