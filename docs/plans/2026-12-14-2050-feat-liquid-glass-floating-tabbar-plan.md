---
title: "Liquid Glass Floating Tabbar - Plan"
type: feat
date: 2026-12-14
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Liquid Glass Floating Tabbar - Plan

## Goal Capsule

- **Objective:** Main H5, Child H5, and Android-hosted remote H5 use one floating liquid-glass bottom navigation that keeps every existing route, tab permission, theme, icon, badge, accessibility contract, and page-cache behavior intact while leaving no content or bottom-fixed UI obscured.
- **Means:** Extend Vant's `van-tabbar` and `van-tabbar-item` with a shared, explicitly exported `@numina/shared/liquid-tabbar` module and app-local route/tab wrappers; use DOM-measured lens geometry, one inset/reserve token system, and a route-driven interaction state machine (KTD1–KTD7).
- **Authority:** The issue's Architecture Constraints, KTDs, acceptance criteria, and execution order are the product constraints. Product behavior wins on user-visible behavior; KTDs win on implementation mechanism; unit-local guidance never overrides either.
- **Execution profile:** One feature branch delivered as five sequential PR groups matching the issue phases: A baseline/material/layout, B shared lens and route sync, C drag/accessibility/motion, D visual adaptation and mandatory scroll minimize, E Android verification and full regression. Each group merges only after the previous group's gate passes; Android native work remains a separate evidence-gated follow-up. The implementer finishes verification and captures before/after evidence; the requester decides any native change.
- **Stop conditions:** Stop before implementation if the current checkout no longer contains both Vant wrappers or the documented route permissions; stop moving forward if layout/material acceptance fails before gestures; stop on any unverified repo invariant instead of guessing. Do not claim Android verification without a real device.

## Product Contract

### Summary

Replace the full-width bottom bars with a floating glass capsule shared in spirit across Main and Child, while keeping Vant as the navigation component and route as the final active state. Deliver material and layout correction first, then the lens, then pointer/keyboard interaction, then visual adaptation and scroll minimization on a verified allowlist of long-list pages after Phases A–C pass, followed by device-accountable regression.

### Problem Frame

The current Main and Child tab bars are fixed, full-width Vant bars at the bottom of a 50px/safe-area strip. Child also applies a scale-only active effect, and both layouts duplicate fixed offsets that will become wrong as soon as the bar floats or minimizes. Users need the floating navigation to remain legible over scrolling content, consistent across themes and roles, and reachable above Android system chrome without changing the apps' business navigation.

### Requirements

**Material and layout**
- R1. Main and Child show a floating glass capsule with 64px normal height, 12px horizontal inset, 8px bottom gap plus the effective safe area, 9999px radius, 5px inner padding, 520px desktop max-width, 22–24px icons, 10–11px labels, at least 44×44px targets, and initial 20px blur plus 160% saturation. Vant border, placeholder, and internal safe-area padding are disabled.
- R2. Main inherits existing theme tokens and `data-theme`; Child keeps Clay warm cream, dark teal, and ochre tokens. Shared glass styles are scoped to the tabbar and do not alter other Vant tabbars, nav bars, popups, or ordinary tabs.
- R3. Without `backdrop-filter`, the capsule remains navigable with an opaque, high-readability fallback. The glass has visible edge highlights, inner shading, and soft outer shadow; content scrolling behind it visibly changes the blurred backdrop.
- R4. The capsule stays clear of every first-level page's last usable item, focused inputs, bottom action bars, fixed buttons, travel controls, PWA install prompt, and modal overlays. One shared inset/reserve owner prevents double safe-area padding.

**Lens and interaction**
- R5. One active lens is measured from the rendered tab items, not hard-coded index or equal widths; it updates after initial render, route changes, viewport/orientation changes, role or tab-count changes, and KeepAlive activation. It hides when no valid selected item exists, never intercepts pointer input, and does not animate from an invalid first position.
- R6. Route state is the final source of truth. A failed navigation, guard redirect, back/forward navigation, or external role change leaves the lens on the tab the real route selected. Main retains `AIBrainIcon`, custom `aria-label`, and `data-tab`; Child removes the old scale-only selected treatment and uses the shared motion.
- R7. Tabbar interaction supports normal tap, press feedback, elastic settling, and horizontal drag selection. The pointer state machine is `idle → pressed → dragging → settle → idle`, uses an approximately 8px horizontal-dominant threshold, captures only after threshold, commits at most one navigation after pointer-up, and handles cancel, lost capture, destroy, external route changes, and synthetic click de-duplication.
- R8. The tabbar does not hijack page scrolling, system back, or multi-touch zoom. Enter/Space activation, focus-visible styling, screen-reader tab semantics, role, `aria-selected`, badges, dots, icon slots, and Vant change behavior remain intact.
- R9. `prefers-reduced-motion` removes elasticity and drag deformation while keeping basic navigation. Keypresses and focus remain stable during pointer interaction.
- R10. Scroll minimize is mandatory: long-list first-level pages on the verified allowlist compact from 64px to about 54px after about 48px cumulative downward scroll and restore after about 24px reverse scroll, at page top, on a touch that targets the tabbar or keyboard focus, and after route/popup/overlay transitions. Touches on page content do not restore; a pointer drag begun while compact keeps stable geometry until pointer-up. Compacting keeps labels legible, preserves 44px hit targets, and remeasures the lens through the existing resize path. The layout's maximum reserve does not change during compacting, and no first-level navigation is hidden completely. Complex learning, AI chat, map, 3D, and fullscreen teaching pages are excluded unless independently verified.

**Compatibility and quality**
- R11. Android remains a remote-H5 Capacitor shell with no native tabbar and no backend, database, authentication, or server-connection changes. Gesture navigation, three-key navigation, landscape, keyboard, back history, double-back exit, deep links, and Main/Child switching are verified against the real H5 served to the device; the effective CSS inset consumes Capacitor's injected custom property on WebView versions that require it, and native inset code is added only if device evidence proves both CSS paths insufficient.
- R12. Main ECharts pages, Child Three.js/Cytoscape pages, drag, and scroll minimize do not introduce an idle animation loop or obvious frame-rate regression. Pointer, scroll, resize, and rAF work is passive/coalesced and cleaned up on deactivation or unmount.
- R13. Unit, E2E, and visual coverage prove 4/5-tab geometry, dynamic role changes, route-prefix matching, failed navigation, pointer cancellation, single navigation after drag, reduced motion, listener cleanup, Main/Child light/dark layouts, 320/375/390/430px and desktop widths, popup/ActionSheet layering, last-item/fixed-bar clearance, PWA prompt placement, and Android device states. All added behavior has tests; no screenshot-only sign-off.

### Key Decisions

- **Keep Vant as the component boundary.** Use `van-tabbar` and `van-tabbar-item` in both apps; shared code supplies material, measurement, lens rendering, state-machine logic, and CSS, not a second navigation component. Governs R1, R6, R8.
- **Use one shared token/lens owner.** Put reusable geometry, CSS, and Vue lifecycle logic in an explicit `liquid-tabbar` submodule rather than duplicating Main and Child implementations. Governs R1, R4, R5, R10.
- **Treat route, not the tabbar ref, as the selected-state authority.** Lens animation is visual feedback; route change and successful navigation are the durable state. Governs R5, R6, R7.
- **Make scroll minimize a required Phase D gate.** The user chose mandatory inclusion rather than optional follow-up; it ships only after A–C pass and only on an allowlist of verified first-level long-list pages. Governs R10, R12, R13. (session-settled: user-directed — chosen over optional Phase D follow-up: the issue's scroll behavior is required for acceptance while still gated after core implementation.)

### Scope Boundaries

**In scope**
- Main H5, Child H5, shared `@numina/shared/liquid-tabbar`, their shared styles/tokens, Vant wrappers, layout clearance, first-level long-list scroll minimize, accessibility/motion behavior, and test/verification updates.
- Android verification against the actual remote H5, including documenting unverified device cases if hardware is unavailable.

**Deferred to follow-up work**
- A native Android inset bridge, native tabbar, Android version bump, and APK source change only if real-device evidence shows CSS env inset handling inadequate.
- Scroll minimize on AI chat, learning map, smart-tutor/teach-back, 3D castle/ocean, and fullscreen learning is excluded from the Phase D allowlist and may be added only after separate per-page real-browser validation of its scroll owner.

**Outside this product's identity**
- Backend API, database, authentication, server connection, route architecture, permission policy, or KeepAlive cache-list redesign.
- A replacement UI framework, Vue Router replacement, Vant fork, node_modules edits, WebGL liquid renderer, or new third-party runtime animation/glass dependency.

### Dependencies

- Frontend workspace toolchain and both app Vitest setups; shared package currently has typecheck only and needs a small test setup for the new submodule.
- Existing Vant auto-import and Vant dedupe configuration; preserve the current single Vant version.
- Playwright Chromium, WebKit, and visual configs; existing E2E is Chromium-only and must be extended for the required matrix or explicitly marked unavailable.
- A real Android device with a known System WebView version and a locally or remotely served modified H5 for the device gate.

### Sources

- [Issue #256](https://github.com/vincentruan/numina/issues/256)
- `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`
- `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`
- `frontend/apps/main/src/style.css`, `frontend/apps/child/src/assets/clay.css`
- `frontend/packages/shared/package.json` and `frontend/packages/AGENTS.md`
- Apple HIG tab bars and WWDC25 Liquid Glass; Vant 4.10.2 Tabbar source; MDN `backdrop-filter`; Android WebView window-insets documentation
- `docs/solutions/tooling-decisions/pnpm-workspace-duplicate-vant-provide-inject-broken.md`
- `docs/solutions/ui-bugs/action-sheet-clipped-in-transformed-container.md`
- `docs/solutions/ui-bugs/onboarding-overlay-blocks-navigation.md`
- `docs/solutions/ui-bugs/dark-mode-inline-style-specificity-2026-05-30.md`
- `docs/solutions/ui-bugs/vue3-transition-keepalive-blank-screen.md`

## Planning Contract

### Key Technical Decisions

- KTD1. **Shared boundary is a Vant-free `@numina/shared/liquid-tabbar` submodule plus app-local wrappers.** The current `@numina/shared` contract is framework-free, so amend that rule explicitly for this submodule rather than importing Vant or Vue into the package root. The submodule exports named CSS tokens/primitives, pure geometry/state helpers, and a separate TypeScript composable/lens controller; `AppTabBar.vue` and `ChildTabBar.vue` retain router, auth, i18n, Iconify/Vant slots, permission logic, and event handling. Add an explicit `./liquid-tabbar` package export for both the stylesheet and the composable, keep the root `src/index.ts` re-export named and side-effect-free, and let each app's Vite bundler consume the plain `.css`; do not introduce a `.vue` SFC or a second Vue/Vant dependency into the shared package. This keeps Vant auto-import and one Vant instance intact.
- KTD2. **One geometry and token contract owns the capsule.** Shared constants/CSS expose `--liquid-nav-height`, `--liquid-nav-gap`, `--liquid-nav-safe-area`, `--liquid-nav-occupied`, and `--liquid-nav-reserve`; the effective safe-area value consumes Capacitor's injected `--safe-area-inset-bottom` when present and otherwise `env(safe-area-inset-bottom, 0px)`, with no additive fallback. Measure the actual rendered tabbar and tab items with DOM geometry. Layout padding and bottom-anchored UI consume reserve/occupied, while Vant safe-area internals are disabled. Main ceremony dimming remains an app-local override.
- KTD3. **Glass is a local scoped material with a feature-detected fallback.** Use a transparent capsule shell, one bounded backdrop-filter layer, theme token gradients/borders/highlights/shadows, and a solid fallback under `@supports`. Keep blur on a bounded layer and animate only transform/opacity; avoid backdrop roots from transformed/opacity ancestors where possible, since MDN notes those ancestors redefine what a child filters. No fixed-position bottom UI may be a descendant of the backdrop-filter or transformed capsule layer; keep input bars, action bars, install prompts, and overlays as siblings or body-teleported with explicit z-index order. Do not apply glass to content or stack glass inside glass.
- KTD4. **Route drives selection; the lens observes geometry.** Route-derived active name is authoritative after successful router navigation. On push rejection, guard redirect, back/forward, or external role change, remeasure the route's current item and hide rather than retain a phantom lens. Initial geometry is suppressed until measured; `ResizeObserver`, `nextTick`, route watchers, and KeepAlive activation schedule only visual measurement.
- KTD5. **Interaction is a single pointer/keyboard state machine with Vant change as the pointer-click path.** Press begins below drag threshold; only horizontal-dominant movement beyond threshold enters dragging and requests pointer capture. Dragging updates visual position only; pointer-up selects the nearest valid visible tab and submits one route transition. Cancel/lost capture/destroy/external route change resets. Suppress the post-drag synthetic click, while preserving ordinary tap's Vant `change`, ARIA, and keyboard behavior. Vant 4.10.2 does not wire Enter/Space for tab items, so the shared controller adds that keyboard path and invokes the same single-navigation routine. Use reduced-motion branches for deformation and elastic settle.
- KTD6. **Overlay and keyboard coordination is explicit, not a z-index race.** The floating bar stays below existing modal/popup/onboarding/install-prompt layers, suppresses drag/focus handling while a modal overlay is open, and never adds safe-area inset a second time. Any transform state stays on the bounded shell; popups remain siblings/body-teleported, and fixed bottom UI consumes shared occupied/reserve tokens. Child's existing KeepAlive/Transition anti-pattern remains untouched unless a focused regression test shows the tabbar itself exposes it; test sub-page→tab return explicitly.
- KTD7. **Scroll minimize is a hidden-chrome state machine, not a global window assumption.** Resolve the real scroll container per allowed first-level route (document or known inner scroller), use passive scrolling plus rAF coalescing and hysteresis (64→54px after ~48px down, restore after ~24px up/top/touch/focus/route/popup). Keep layout reserve at the maximum. Allowlist plain long-list routes and exclude complex pages; reset and detach on deactivation/unmount. No idle loop and no blur animation during scroll.

### High-Level Technical Design

```mermaid
flowchart LR
  Route[Vue route + role store] -->|active name / visible tabs| Controller[shared liquid-tabbar controller]
  DOM[Vant tabbar DOM + actual scroll container] -->|ResizeObserver / passive scroll / geometry| Controller
  Pointer[Pointer Events / keyboard] -->|press, drag, settle, one navigation| Controller
  Controller -->|CSS vars + lens transform| Capsule[floating glass capsule]
  Controller -->|state / selected name| Tabbar[Vant van-tabbar-item]
  Controller -->|pause / restore hooks| Overlay[popup, keyboard, overlay, route border]
```

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> pressed: pointerdown
  pressed --> dragging: horizontal > threshold
  pressed --> idle: pointerup/cancel (tap stays Vant)
  dragging --> settle: pointerup (nearest tab, once)
  dragging --> idle: cancel/lost capture/route change
  settle --> idle: lens animation complete / reduced motion
  settle --> dragging: new valid pointerdown
```

```mermaid
flowchart TB
  Top[scrollTop / direction delta] --> Down[accumulate down]
  Down -->|~48px| Compact[compact 54px chrome]
  Down -->|reverse ~24px or top| Expanded[expanded 64px]
  Compact -->|touch / focus / route / popup| Expanded
  Compact -->|excluded route or destroy| Detach[reset and cleanup]
```

These diagrams are directional guidance for ownership and state flow, not implementation syntax.

### Implementation Constraints

- Follow `frontend/AGENTS.md`: Vue `<script setup lang="ts">`, no `any` or `@ts-ignore`, i18n for user-facing text, Vant auto-import, scoped CSS variables, 22px icons with 44px targets, and incremental formatting.
- Preserve `--child-tabbar-height` as a compatibility alias for the LearningMap source contract while introducing shared `--liquid-nav-*` variables; do not introduce `--van-tabbar-height` in source.
- Do not change route tables, permission guards, KeepAlive include lists, backend contracts, Android setup pages, `MainActivity`, network settings, or WebView navigation without evidence and an explicit follow-up.
- Do not use inline theme colors; use Main's semantic tokens and Child's token pair in both `:root` and `[data-theme="dark"]`. Existing `--color-muted`-based inactive labels must be validated at 4.5:1 effective contrast.
- Preserve Vant class names and existing `.van-tabbar`/`[class*="tabbar"]` test selectors where practical; do not rely only on visual screenshots.
- If adding test tooling to `@numina/shared`, scope it to the new submodule and use explicit package exports; do not create a second Vant installation.

### Assumptions and Deferred Unknowns

- Assumption: The shared submodule can be source-exported from `frontend/packages/shared` through Vite's workspace allowance without a separate package build; verify the actual Vitest/Vite resolution during U1.
- Assumption: Main's document scroll remains the primary scroll container; the implementer must verify any inner scroll container before enabling a page in the scroll minimize allowlist.
- Assumption: The checked-in Android shell uses Capacitor 8.6 and its SystemBars CSS-inset bridge; the device gate must record the System WebView major version and effective inset rather than assuming every Android WebView exposes `env()` directly.
- Assumption: Main's child-role tab count is 4 and adult-role count is 5; Child remains 5. Preserve existing app-owned permission/tab definitions.
- Deferred implementation detail: choose exact CSS values for theme token pairs, highlight layers, and fallback opacity after visual contrast checks; do not hardcode a theme from a screenshot.
- Deferred implementation detail: choose whether shared composable tests use the app Vitest project or a minimal package-local Vitest config, but keep tests colocated and cleanup assertions explicit.
- External source gap: Apple HIG page body is not machine-readable in this planning pass; use the issue's named constraints and WWDC material for guidance and mark that page as not independently verified in implementation notes. Capacitor 8.6 source confirms WebView <140 uses injected `--safe-area-inset-*` custom properties, while WebView >=140 requires `viewport-fit=cover` for `env()` passthrough; the device gate must inspect the effective value.

## Implementation Units

### PR1: Phase A — Baseline audit, floating material, and inset correction

Waits on: none.

### U1. Audit baseline and lock shared boundaries

- **Goal:** Record the current tabbar, layout, route, safe-area, overlay, theme, KeepAlive, and test contracts before changing behavior.
- **Requirements:** R1, R4, R11, R13.
- **Dependencies:** None.
- **Files:** `frontend/packages/AGENTS.md`, `frontend/packages/shared/package.json`, `frontend/packages/shared/src/index.ts`, `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`, `frontend/apps/main/src/components/common/__tests__/AppTabBar.spec.ts`, `frontend/apps/child/src/pages/learning/LearningMapPage.test.ts`.
- **Approach:** Capture the current failing/known source contracts and list every bottom-affecting selector in both apps; define the shared submodule's explicit exports and the package invariant carve-out documented in KTD1. Decide the exact compatibility aliases for Child and Main before touching CSS. Keep baseline screenshots/notes as verification evidence rather than adding a second design system.
- **Patterns to follow:** Existing `frontend/packages/AGENTS.md` export table, Main's `AppTabBar.spec.ts`, Child's source-contract test, and existing Playwright/visual config.
- **Test scenarios:**
  - The shared package exposes only the named `liquid-tabbar` entry points and no Vant import leaks into the package root.
  - Existing AppTabBar behavior remains green before the visual refactor: owner/member five tabs, child four, Main route-prefix mapping, Child route synchronization.
  - LearningMap's compatibility assertion remains explicit about `--child-tabbar-height` and does not accidentally require a Vant tabbar height token.
- **Verification:** A reviewer can point to the intended token/alias ownership table and all current affected bottom-anchor selectors; baseline tests run and their results are recorded without claiming visual completion.

### U2. Add shared liquid-tabbar tokens, material, and fallback

- **Goal:** Implement the scoped floating capsule material and shared size/token contract without lifting app-local business behavior into the package.
- **Requirements:** R1, R2, R3, R4.
- **Dependencies:** U1.
- **Files:** `frontend/packages/shared/src/liquid-tabbar/index.ts`, `frontend/packages/shared/src/liquid-tabbar/liquid-tabbar.css`, `frontend/apps/main/src/style.css`, `frontend/apps/child/src/assets/clay.css`, `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`, plus new/extended tabbar unit/material tests.
- **Approach:** Define the shared height/gap/occupied/reserve custom properties and a bounded capsule shell with transparent Vant backgrounds, 64px/12px/8px/9999px/5px geometry, desktop max-width, 44px targets, icon/label sizing, border/highlight/shadow layers, and `@supports` fallback. Map Main and Child theme tokens into the shared layer without inline colors. Replace the fixed full-width Vant positioning and layout/install-prompt offsets with `--liquid-nav-*` variables; implement the effective safe-area fallback so Capacitor WebView below 140 and standard `env()` paths are mutually exclusive. Keep Child's legacy alias as a compatibility export. Keep ceremony's `.app-tabbar` opacity behavior.
- **Patterns to follow:** Main `:root`/`[data-theme='dark']` token pairs, Child `:root`/`[data-theme="dark"]` token pairs, existing Vant specificity overrides in `AppTabBar.vue`, existing install-prompt z-index and slide-up behavior.
- **Execution note:** Run the material/layout gate before gesture work; if the capsule cannot show scrolling content through a bounded blur layer, stop and fix the material rather than proceeding to the lens.
- **Test scenarios:**
  - At 390×844 and 320px width, the capsule has the required normal height, 12px side inset, 8px bottom gap plus emulated safe area, 520px desktop cap, and 44px hit targets.
  - Main light/dark and Child light/dark retain their respective tokens; active and inactive labels meet 4.5:1 against the effective glass/fallback surface.
  - With `backdrop-filter` unsupported, the capsule still has an opaque readable surface and all tabs remain clickable; with support, scrolling content visibly changes behind the bounded layer.
  - A simulated Capacitor pre-140 `--safe-area-inset-bottom` value and a standard `env()` value produce one effective inset, never their sum.
  - Main's ceremony-mode still dims the tabbar, and no ordinary Vant tabbar/nav-bar/popup changes appearance.
  - Layout last-item clearance and install prompt placement use the shared occupied/reserve values; `--child-tabbar-height` remains valid for LearningMap and its test.
- **Verification:** Focused material/layout tests, light/dark screenshot comparisons, and a manual/keyboard smoke check in a real browser pass at representative widths before U3 begins.

### PR2: Phase B — Shared liquid lens and route synchronization

Waits on: PR1 merge or deployment of Phase A; the group may be built ahead of merge but U3 depends on the U2 token contract.

### U3. Build DOM-measured lens controller and shared lifecycle

- **Goal:** Add one shared composable/controller that computes lens geometry from actual rendered items and keeps observers clean across component lifecycle.
- **Requirements:** R5, R6, R11, R12.
- **Dependencies:** U2.
- **Files:** `frontend/packages/shared/src/liquid-tabbar/useLiquidTabbar.ts`, `frontend/packages/shared/src/liquid-tabbar/geometry.ts`, `frontend/packages/shared/src/liquid-tabbar/__tests__/geometry.spec.ts`, `frontend/packages/shared/src/liquid-tabbar/__tests__/useLiquidTabbar.spec.ts`, `frontend/packages/shared/package.json`, `frontend/packages/shared/tsconfig.json` if needed.
- **Approach:** Accept the actual nav container, active name, visible tab names/items, and optional lifecycle/hook callbacks; measure item rectangles relative to the capsule and update a single transform/width style without assuming equal divisions. Schedule via `nextTick`, `ResizeObserver`, viewport/orientation change, route changes, role/tab changes, and `onActivated`; hide with no valid selection and suppress first-frame slide. Track listeners/observers/rafs for deterministic cleanup on deactivate/unmount. Keep route/tab mapping supplied by each app.
- **Execution note:** Test geometry and lifecycle before wiring visual lens movement into both apps.
- **Test scenarios:**
  - Four and five visible tabs produce lens bounds matching each rendered item, including asymmetric widths if a custom icon or max-width changes a tab.
  - Route prefix change moves the active name without mutating tab definitions; role change removes/adds an item and remeasures/hides when selection is invalid.
  - Initial render has no slide from a stale position; viewport, orientation, and reactivation wake remeasurement.
  - No valid selected item or zero-size measurement hides the lens; observer/listener/rAF cleanup removes every resource on deactivate and unmount.
- **Verification:** Shared geometry/lifecycle tests are deterministic under fake timers/observers, and no listener leaks or idle callbacks remain after teardown.

### U4. Integrate route-authoritative lens into Main and Child Vant wrappers

- **Goal:** Apply the shared lens visual to both existing Vant tabbars while keeping app-owned route, auth, i18n, icons, events, and ARIA semantics.
- **Requirements:** R5, R6, R7, R8.
- **Dependencies:** U3.
- **Files:** `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, `frontend/apps/main/src/components/common/__tests__/AppTabBar.spec.ts`, new `frontend/apps/child/src/components/__tests__/ChildTabBar.spec.ts`, `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`, `frontend/apps/main/tests/setup.ts`, `frontend/apps/child/tests/setup.ts`.
- **Approach:** Pass route-derived active names and visible items from each wrapper to the shared controller; render one non-interactive lens layer inside the capsule and make selected Vant item backgrounds transparent. Main keeps `AIBrainIcon`, custom labels, `data-tab`, and route-prefix mapping. Replace Child's writable `activeTab` ref/watch with a computed route-derived value and `:model-value`, like Main, while keeping its replace-on-current-tab behavior. Watch route transitions only to measure after the actual resolved route; do not write route state from the lens.
- **Patterns to follow:** Existing Main computed route mapping and Child `routeToTab`/`router.replace` behavior; Vant `role="tablist"` and item `aria-selected` must be treated as fixed contract.
- **Test scenarios:**
  - Main owner/member and child role render 4/5 correctly and the lens follows `/finance`, `/assets/:id`, `/wishes/:id`, `/liabilities/:id`, `/ai/chat`, `/settings`, `/baby`, and unknown-route fallback.
  - Child's five route names, route-prefix/fallback, and same-route replace remain unchanged while the old selected scale is absent.
  - Successful route change moves the lens once; rejected/guard-redirected navigation remeasures the final route and never shows a phantom selected tab.
  - Badge/dot/icon slots, AI custom label, `data-tab`, ARIA, keyboard tab semantics, and Vant change events still work.
- **Verification:** App unit tests and focused browser route tests pass on Main and Child, including browser back/forward and a guard redirect.

### PR3: Phase C — Drag interaction, accessibility, and motion

Waits on: PR2 merge or deployment of Phase B; build may begin after U3 interfaces are stable.

### U5. Implement shared pointer state machine and drag-to-select

- **Goal:** Add press, horizontal drag preview, elastic settle, and single navigation without interfering with native taps, vertical scrolling, or multi-touch zoom.
- **Requirements:** R7, R8, R9, R12.
- **Dependencies:** U4.
- **Files:** `frontend/packages/shared/src/liquid-tabbar/useLiquidTabbar.ts`, `frontend/packages/shared/src/liquid-tabbar/interaction.ts`, `frontend/packages/shared/src/liquid-tabbar/__tests__/interaction.spec.ts`, `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, `frontend/apps/main/src/components/common/__tests__/AppTabBar.spec.ts`, new `frontend/apps/child/src/components/__tests__/ChildTabBar.spec.ts`.
- **Approach:** Implement `idle → pressed → dragging → settle → idle` in the shared controller with roughly 8px horizontal-dominant threshold, pointer capture only after entering drag, nearest visible tab resolution on pointer-up, and at most one route callback. Handle `pointercancel`, `lostpointercapture`, component destroy, external route changes, and suppression of the synthetic click after drag. Preserve ordinary tap's Vant `change` path; ignore secondary pointers and vertical gesture dominance. Wire Enter/Space on the tab item to the same single-navigation routine because Vant 4.10.2 has click-only activation. Apply press scale and settle only where motion is allowed.
- **Test scenarios:**
  - A tap under threshold leaves Vant change to perform exactly one navigation and does not request pointer capture; Enter and Space each perform exactly one navigation on the focused tab.
  - A horizontal drag previews the lens, does not route mid-drag, then routes once to the nearest tab on pointer-up; no duplicate synthetic click navigation occurs.
  - Vertical-dominant movement and multi-touch do not enter drag, and page scroll/zoom remains usable.
  - Pointer cancel/lost capture/route mutation mid-drag resets the visual state with no navigation; reduced motion uses immediate selection without spring deformation.
  - Destroy/deactivate removes capture/listeners/rAF and leaves no stale settle timer.
- **Verification:** Interaction unit tests plus real pointer smoke/E2E tests cover tap, drag, cancel, mixed vertical movement, reduced motion, and cleanup.

### U6. Complete focus, screen-reader, and reduced-motion contract

- **Goal:** Make the visual interaction layer accessible and keyboard-complete while retaining Vant's tab semantics.
- **Requirements:** R8, R9, R13.
- **Dependencies:** U5.
- **Files:** `frontend/packages/shared/src/liquid-tabbar/liquid-tabbar.css`, `frontend/packages/shared/src/liquid-tabbar/useLiquidTabbar.ts`, `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, relevant tabbar unit/a11y tests and Playwright specs.
- **Approach:** Add Enter/Space activation on the Vant item using the shared single-navigation routine (Vant 4.10.2 does not provide it itself), expose a visible `:focus-visible` ring that is not clipped by the capsule, and keep `role`, `aria-selected`, labels, and live region-free selection semantics intact. Add reduced-motion branches for press scale, drag deformation, lens settle, and scroll compact transition. Do not add arrow-key semantics beyond what Vant provides unless an existing contract requires it; test current keyboard behavior first.
- **Test scenarios:**
  - Keyboard focus reaches each visible tab, each of Enter and Space activates exactly once with no duplicate route call, focus-visible remains visible on light/dark and narrow widths, and selected state is announced/represented in DOM.
  - Reduced motion disables elastic/deform transitions while preserving focus, click, drag destination, and route navigation.
  - Drag/keyboard focus does not move page scroll or trap focus; an external route change resets focus/lens interaction state safely.
- **Verification:** Accessibility and reduced-motion tests pass, and a keyboard-only browser smoke verifies Main/Child navigation with no visual focus clipping.

### PR4: Phase D — Visual adaptation and mandatory scroll minimize

Waits on: PR3 merge or deployment of Phase C; scroll minimize cannot start until Phases A–C gates pass.

### U7. Adapt Main and Child pages to shared reserve/occupied tokens

- **Goal:** Correct every first-level page and bottom-fixed UI that directly depends on the old 50px bar while preserving ceremony and page-cache behavior.
- **Requirements:** R2, R4, R10, R11.
- **Dependencies:** U5, U6.
- **Files:** `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`, `frontend/apps/main/src/components/ai-chat/InputBox.vue`, `frontend/apps/main/src/components/ai/AIChatSkeleton.vue`, `frontend/apps/main/src/components/ai/AIChatBox.vue`, `frontend/apps/main/src/pages/TravelDetailPage.vue`, `frontend/apps/main/src/components/travel/TravelTripPanel.vue`, finance/detail fixed action bars that reference the tabbar band, `frontend/apps/child/src/pages/learning/LearningMapPage.vue`, `frontend/apps/child/src/components/learning/castle3d/CastleKnowledgePanel.vue`, `frontend/apps/child/src/assets/clay.css`, plus focused unit/source-contract tests.
- **Approach:** Replace tabbar-band constants with occupied/reserve while leaving unrelated form/popup insets alone. Keep `--child-tabbar-height` as compatibility alias and update LearningMap assertions deliberately. Keep Main's `.ceremony-mode .app-tabbar` selector intact; if a root wrapper changes, carry the class. Do not touch KeepAlive include lists or Child's Transition architecture. Review fixed action bars, PWA prompts, and teleported popup/picker/action-sheet layering against KTD6.
- **Test scenarios:**
  - Main finance/travel fixed bars, AI input area, FABs, and bottom action sheets clear the floating capsule at 320px and safe-area emulation; no double bottom inset appears.
  - Child learning map controller/recommendation cards and castle panels remain uncovered, and source-contract tests still enforce the explicit compatibility alias.
  - Install prompt is above the floating bar, not behind it; ceremony-mode still dims the bar; popup mask/overlay remains above and interactive.
  - Rapid tab click, back/forward, popup open/close, and sub-page return preserve page state without a new blank-screen regression.
- **Verification:** Page-by-page bottom anchor audit plus Run unit/E2E/visual checks for Main and Child at narrow/mobile/desktop widths.

### U8. Implement scroll minimize allowlist, hysteresis, and lifecycle

- **Goal:** Ship the required compact/restore behavior on verified first-level long-list pages without causing page jump or interfering with complex pages.
- **Requirements:** R10, R12, R13.
- **Dependencies:** U7.
- **Files:** `frontend/packages/shared/src/liquid-tabbar/scroll.ts`, `frontend/packages/shared/src/liquid-tabbar/useLiquidTabbar.ts`, `frontend/apps/main/src/components/common/AppTabBar.vue`, `frontend/apps/child/src/components/ChildTabBar.vue`, `frontend/apps/main/src/layouts/MainLayout.vue`, `frontend/apps/child/src/layouts/ChildLayout.vue`, first-level page config or allowlist exports for verified Main/Child pages (`frontend/apps/main/src/pages/DashboardPage.vue`, `frontend/apps/main/src/pages/FinanceHubPage.vue`, `frontend/apps/child/src/pages/ChildHomePage.vue`, `frontend/apps/child/src/pages/ChildTasksPage.vue`, `frontend/apps/child/src/pages/ChildWishesPage.vue`, `frontend/apps/child/src/pages/ChildTreasuresPage.vue`, `frontend/apps/child/src/pages/ChildLedgerPage.vue` as candidates to verify; keep only pages whose real scroll owner is confirmed), `frontend/packages/shared/src/liquid-tabbar/__tests__/scroll.spec.ts`, app-specific scroll-minimize tests.
- **Approach:** Resolve document or known inner scroll containers only on the allowlist; track cumulative direction with hysteresis, scroll top, tabbar-targeted touch/keyboard focus, route, popup/overlay, and deactivation resets. Coalesce scroll events with passive listeners and rAF; change only bounded capsule transform/height/label opacity, never layout reserve. Keep compact state visual on the capsule while max reserve remains in Layout; preserve 44px hit targets, keep labels readable (optional reduced opacity), and let the existing resize/lens path remeasure after height changes. Start with the concrete candidate allowlist below, verifying each page's actual scroll owner before enabling it; if a candidate is not a long-list page in the current checkout, record why it was removed rather than silently shipping zero entries. Exclude AI, learning map, smart-tutor/teach-back, 3D castle/ocean, and fullscreen learning by default; add any page only after verifying its actual scroll owner.
- **Execution note:** Prove the allowlist page-by-page in a real browser before enabling each entry; do not assume window scrolling from route names alone.
- **Test scenarios:**
  - Downward cumulative scroll at the hysteresis threshold enters compact; reverse cumulative scroll restores; reaching top, touching, or focusing a tab restores immediately.
  - Compact does not change document bottom padding or last-item position; route change and popup/overlay open close reset or pause state; excluded complex routes never attach a scroll listener.
  - A page with an inner scroll container uses that container, not window; teardown cancels rAF and removes listeners; reduced motion uses an immediate state change without transition.
  - Rapid alternating scroll does not thrash compact/expanded states or create an idle loop.
- **Verification:** Scroll-minimize unit tests plus browser checks on every allowlisted Main/Child page and explicit exclusion checks on AI/learning/3D/fullscreen pages pass.

### PR5: Phase E — Android device verification and full regression

Waits on: Phase D merge or deployment of the modified H5 to the server the Android shell reaches; device testing cannot prove a local-only build.

### U9. Execute Android real-device gate and document evidence

- **Goal:** Prove the remote H5 works in the real Capacitor shell across system navigation modes, input, orientation, back, deep links, and Main/Child switching; determine whether native inset work is needed.
- **Requirements:** R11, R13.
- **Dependencies:** U8.
- **Files:** `frontend/apps/android/AGENTS.md` verification notes only if a reproducible device checklist needs documenting; no native source edit in this unit unless a separately approved follow-up is opened. Update relevant E2E/visual specs if a device-discovered CSS/test issue requires it.
- **Approach:** Record device model, Android version, System WebView version, edge-to-edge setting, gesture/three-key mode, orientation, and H5 build/URL. Run the issue's device matrix against the remote Main/Child H5. Confirm no native tabbar; inspect WebView insets and backdrop fallback. If CSS env is sufficient, make no APK change. If it is insufficient, stop and record exact reproduction plus minimal proposed bridge as a separate native follow-up with rollback. Do not alter `MainActivity`, back handling, network security, or WebView navigation without evidence.
- **Test scenarios:**
  - Gesture and three-key modes show the capsule above system chrome with no overlap; landscape and keyboard show/withdraw retain safe distance.
  - System back, double-back exit, deep link, adult→child switch, and reload keep routes/lens/history semantics correct.
  - Unsupported WebView/backdrop environment uses readable opaque fallback; tap/drag works and App/WebView does not intercept vertical gestures.
  - Recorded evidence identifies any missing inset and decision to keep H5-only or open a native bridge follow-up.
- **Verification:** Completed device checklist with screenshots/video or exact reproduction notes; native source remains unchanged unless a separate follow-up is explicitly approved. Desktop Chromium results are not substituted for this gate.

### U10. Complete full automated regression matrix and delivery evidence

- **Goal:** Run the repository's full required verification set and produce honest delivery evidence, including unverified items and rollback path.
- **Requirements:** R13, R12.
- **Dependencies:** U9.
- **Files:** new/updated `tests/e2e/**` tabbar specs, `tests/visual/**` tabbar visual specs and config, app/shared unit specs, and delivery evidence notes (do not commit generated screenshots).
- **Approach:** Add Playwright projects/specs for Main/Child, light/dark, 320/375/390/430/tablet/desktop, Chromium and WebKit where installed, rapid clicks/drags, browser back/forward, popup/action sheet, last-item/fixed-bar clearance, PWA prompt placement, and glass over normal/high-contrast/dark/scrolled backgrounds. Run required lint, typecheck, test:run, build, focused E2E, and visual regression. Record exact commands/results, changed files, shared dependency notes, before/after and light/dark screenshots, device verdict, unverified items, risks, and rollback (revert shared submodule/wrappers/tokens/tests; no data migration).
- **Execution note:** Treat missing WebKit or device binaries as explicit unverified items, never as passed.
- **Test scenarios:**
  - All required viewport/theme/browser navigation scenarios pass or are listed with the exact unavailable prerequisite.
  - Visual assertions capture transparent glass, fallback surface, scrolled content, overlays, and fixed bottom controls; screenshot output is not committed.
  - Build/typecheck/test/lint leave no stale-cache, duplicate-Vant, listener, or source-contract regressions.
- **Verification:** Full command/result record and visual/device evidence satisfy R13; the final report clearly separates verified, failed, and unverified results.

## Verification Contract

| Scope | Gate | Done signal |
|---|---|---|
| Shared package | Typecheck plus new liquid-tabbar unit test project/script | Geometry, lifecycle, interaction, scroll cleanup tests pass; Vant is absent from package root |
| Main app | `pnpm --filter frontend lint`, `typecheck`, `typecheck:test`, `test:run`, `build` | Existing AppTabBar tests plus new material/lens/gesture/layout tests pass; build succeeds |
| Child app | `pnpm --filter frontend-child lint`, `typecheck`, `test:run`, `build` | ChildTabBar, route, LearningMap source contract, and new scroll tests pass; build succeeds |
| Workspace | `pnpm -r lint && pnpm -r typecheck && pnpm -r test:run`, plus explicit shared liquid-tabbar tests (or add a shared `test:run` script) | All configured workspace checks pass and shared tests are not silently skipped; unavailable environments are explicitly listed |
| E2E | Playwright Chromium and WebKit projects after adding WebKit to `tests/playwright.config.ts` | Main/Child navigation, drag, reduced motion, back/forward, popup/action-sheet, clearance, and prompt scenarios pass, or WebKit is explicitly reported unverified if its project cannot run |
| Visual | `pnpm exec playwright test --config=tests/visual/visual.config.ts` and focused visual-check spec | Main/Child light/dark, narrow/desktop, contrast and scrolling-backdrop screenshots are reviewed with no unintended clipping |
| Android | Real device checklist from U9 | Device/WebView modes and documented H5 behavior verified; unavailable hardware is marked unverified |

## Definition of Done

- All R1–R13 are implemented and cited by a passing unit or integration/scenario test; no UI behavior is accepted by screenshot alone.
- The floating capsule has verified glass, fallback, theme, contrast, safe-area, layout, overlay, keyboard, and install-prompt behavior in Main and Child.
- One route-driven lens moves from measured DOM geometry, survives role/tab changes and redirects, and supports pointer/keyboard/reduced-motion without duplicate navigation.
- Mandatory scroll minimize works only on the verified first-level allowlist, preserves max reserve, cleans up listeners/rAF/observers, and excludes complex pages.
- Android device results are recorded against the served remote H5; no native change is made without evidence, and any needed bridge is clearly deferred.
- Required lint/typecheck/test/build/E2E/visual results are recorded with exact outcomes; unverified items are disclosed. Temporary experiment code, stale caches, and dead listeners are removed; rollback is a revert of the frontend changes with no data migration.
