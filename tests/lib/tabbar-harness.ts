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
  /** Forces the no-backdrop-filter fallback path in browser tests. */
  disableBackdropFilter?: boolean
  /** Renders the middle entry as the enlarged hero AI tab. */
  heroAI?: boolean
  /**
   * Adds a minimal lens/active-state click handler so browser tests can
   * observe a normal tab change without booting the Vue app.
   */
  interactiveLens?: boolean
}

const DEFAULT_BACKGROUND =
  'repeating-linear-gradient(135deg,#ff7759 0 28px,#fff 28px 56px,#1863dc 56px 84px,#fff 84px 112px)'

export function harnessHtml(options: HarnessOptions): string {
  const theme = options.app === 'main' ? MAIN_CSS : CHILD_CSS
  const htmlDark = options.dark ? ' data-theme="dark"' : ''
  const injected = options.injectedSafeArea && options.injectedSafeArea > 0
    ? `<style>:root{--safe-area-inset-bottom:${options.injectedSafeArea}px}</style>`
    : ''
  const heroAI = options.heroAI
    ? `<style>
       .app-tabbar__item--icon-only .van-tabbar-item__icon{margin-bottom:0;overflow:visible}
       .app-tabbar__item--icon-only .van-tabbar-item__text{display:none}
       .app-tabbar__item--icon-only .van-tabbar-item__icon > *{margin-top:-6px}
       .ai-button-wrapper{transform:none}
       .ai-button-3d{position:relative;isolation:isolate;width:var(--liquid-nav-height);height:var(--liquid-nav-height);padding:9px;border-radius:50%;
         background:linear-gradient(135deg,#fff,#e8ecf2);color:#7d7e80;display:flex;align-items:center;justify-content:center;
         box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 2px 8px rgba(1,1,32,.10)}
       .ai-icon-svg.fg-icon{width:calc(var(--liquid-nav-height) - 22px);height:calc(var(--liquid-nav-height) - 22px)}
       .ai-button-wrapper.active .ai-button-3d{transform:none;color:#ff7759}
       .ai-button-wrapper.active .fg-icon{transform:translate(-50%,-50%)}

       </style>`
    : ''
  const noBackdrop = options.disableBackdropFilter
    ? `<style>
       .liquid-tabbar-shell{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;background:var(--liquid-nav-fallback,rgba(255,255,255,.94))!important}
       .liquid-tabbar-shell::before{background:none!important}
       .liquid-tabbar-shell::after{background:none!important}
       </style>`
    : ''
  const lens = options.withPlacedLens
    ? '<div class="liquid-tabbar-lens is-visible is-settled" style="transform:translate(76px, 0px);width:72px" aria-hidden="true"></div>'
    : '<div class="liquid-tabbar-lens is-settled" aria-hidden="true"></div>'
  const items = [0, 1, 2, 3, 4]
    .map(
      (i) =>
        i === 2 && options.heroAI
          ? `<div role="tab" tabindex="0" aria-selected="${i === 1}" class="van-tabbar-item app-tabbar__item--icon-only ${i === 1 ? 'van-tabbar-item--active' : ''}"><i class="van-tabbar-item__icon"><span class="ai-button-wrapper ${i === 2 ? 'active' : ''}"><span class="ai-button-3d"><svg class="ai-icon-svg fg-icon" viewBox="0 0 24 24"><path d="M12 2l2.5 6.5L21 11l-6.5 2.5L12 20l-2.5-6.5L3 11l6.5-2.5L12 2z" fill="currentColor"/></svg></span></span></i></div>`
          : `<div role="tab" tabindex="0" aria-selected="${i === 1}" class="van-tabbar-item ${i === 1 ? 'van-tabbar-item--active' : ''}"><i class="van-tabbar-item__icon"></i><div class="van-tabbar-item__text">Tab ${i + 1}</div></div>`,
    )
    .join('')
  const interaction = options.interactiveLens
    ? `<script>
       document.querySelector('.van-tabbar').addEventListener('click', (event) => {
         const shell = document.querySelector('.liquid-tabbar-shell')
         const tab = event.target.closest('.van-tabbar-item')
         const lens = shell.querySelector('.liquid-tabbar-lens')
         if (!tab || !lens) return
         const rect = tab.getBoundingClientRect()
         const shellRect = shell.getBoundingClientRect()
         const borderLeft = parseFloat(getComputedStyle(shell).borderLeftWidth) || 0
         const left = rect.left - shellRect.left - borderLeft
         shell.querySelectorAll('.van-tabbar-item').forEach((item) => item.classList.remove('van-tabbar-item--active'))
         tab.classList.add('van-tabbar-item--active')
         lens.style.transform = 'translate(' + Math.round(left) + 'px, 0px)'
         lens.style.width = Math.round(rect.width) + 'px'
         lens.classList.add('is-visible', 'is-settled')
       })
       </script>`
    : ''
  return `<!doctype html><html lang="en"${htmlDark}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>${VANT_CSS}</style><style>${SHARED_CSS}</style><style>${theme}</style>${injected}${heroAI}${noBackdrop}
<style>body{margin:0;min-height:220vh;background:${options.background ?? DEFAULT_BACKGROUND}}</style>
</head><body>
<div class="liquid-tabbar-shell">${lens}
<div role="tablist" class="van-tabbar">${items}</div></div>${interaction}</body></html>`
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
