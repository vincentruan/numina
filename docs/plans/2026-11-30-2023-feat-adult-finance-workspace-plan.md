---
title: Adult Finance Workspace - Plan
type: feat
date: 2026-11-30
topic: adult-finance-workspace
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# Adult Finance Workspace - Plan

## Goal Capsule

- Objective: Parents using Numina on landscape tablets and large touch screens can review family finances, find actions, and inspect evidence in one readable workspace without losing the mobile experience.
- Means: Progressively enhance the existing Dashboard and FinanceHub layouts with a capped content measure, a top status band, a finance side rail, and persistent summary, action, and evidence lanes at wide widths (KTD1).
- Product authority: This plan owns only the adult finance workspace layout. Child learning layouts, the app shell navigation outside FinanceHub, business logic, APIs, and backend behavior are not active scope.
- Execution profile: One pull request, six ordered implementation units. The units may be implemented sequentially in one branch; no separate PR grouping is needed because no unit introduces a schema, permission, or deployment boundary.
- Who finishes and ships: The implementing agent completes all units, runs the Verification Contract, and leaves the branch ready for review. This plan does not itself ship code.
- Stop conditions: Stop and revisit the plan if the work requires changing router structure, KeepAlive names or keys, finance tab state ownership beyond `activeTab`, API/data contracts, child-app code, or the phone interaction path.
- Open blockers: None.

---

## Product Contract

### Summary

The adult finance experience gains a wide-screen workspace that keeps position summary, action queue, and trend evidence visible together. Dashboard and FinanceHub remain the same product surfaces; their routes, cards, tabs, deep links, cached state, and mobile layouts remain intact.

### Problem Frame

On phones, the adult finance pages work as a vertical sequence: parents see a hero card, scan the cards below, then enter FinanceHub tabs to inspect categories. On tablets and large touch screens that same sequence stretches into wide cards and a long scroll, so the screen adds pixels without adding comparison or triage value. The workspace should make the current information easier to use side by side, not introduce a new finance model.

### Key Decisions

- Progressive enhancement of Dashboard and FinanceHub governs R1, R4, R5, and R6. Existing routes, cards, tab semantics, and mobile behavior remain the baseline.
- Full workspace at wide widths governs R3, R7, R8, and R9. The first delivery includes the status band, finance side rail, persistent summary, action queue, and evidence lane rather than a narrower measure-and-charts slice.
- Reuse over abstraction governs R4 and R6. The workspace rearranges existing finance information and card components instead of introducing a shared slot framework.
- Existing finance information only governs R7 and R9. The action queue and evidence lane organize current reminders, wishes, agreements, charts, and analytics without new data sources.

### Requirements

**Layout and breakpoints**

- R1. Phone layouts remain the authoritative mobile experience, with no removal or replacement of the existing bottom-tab interaction.
- R2. Wide-screen behavior activates from content-driven viewport rules, not device-model detection, and covers landscape tablets and large touch screens.
- R3. Wide-screen content uses a fluid width with a readable maximum measure so cards and charts do not stretch into empty full-width rows.

**Dashboard workspace**

- R4. Dashboard wide layout preserves the current overview cards and reorganizes them into a top status band, persistent position summary, action queue, and evidence lane.
- R5. The top status band keeps the primary net-worth and sub-stat information immediately visible without creating new business metrics.
- R6. Existing dashboard cards keep their data contracts, visibility behavior, and lazy-loading behavior when moved into wide-screen lanes.

**FinanceHub workspace**

- R7. FinanceHub wide layout presents finance categories as a side rail while retaining the same category set and active-category meaning as the current tabs.
- R8. The current `?tab=` deep-link contract remains authoritative for selecting the active finance category on wide layouts.
- R9. The selected category's list and related financial information appear in the evidence lane while the persistent summary and action regions remain available.

**Charts and visuals**

- R10. Chart containers use fluid dimensions at wide widths while retaining `autoresize` behavior and correct rendering after orientation changes.
- R11. Wide dashboard charts and allocation visuals are placed in the evidence lane without changing chart data processing or theme behavior.

**Compatibility and touch**

- R12. KeepAlive names, cached page state, and activation refresh behavior remain unchanged for Dashboard and FinanceHub.
- R13. All interactive elements in the wide workspace keep at least 44×44px effective touch targets.
- R14. Light and dark themes use the existing adult CSS variables and Vant theme provider, with no inline color overrides.
- R15. New user-visible labels use i18n, and any new Vant overlay behavior follows the project's auto-import and teleport conventions.

### Key Flows

- F1. Parent reviews finances on a landscape tablet
  - **Trigger:** Parent opens Dashboard on a wide touch screen.
  - **Actors:** Parent
  - **Steps:** Parent sees the top status band, persistent position summary, action queue, and evidence lane; parent follows an existing reminder or wish action into FinanceHub.
  - **Outcome:** The next step is visible without scrolling through a stretched phone stack.
  - **Covers R1, R3, R4, R5, R6, R7, R9.**
- F2. Parent follows a finance deep link
  - **Trigger:** Parent opens or navigates to `/finance?tab=...` on a wide screen.
  - **Actors:** Parent, router
  - **Steps:** FinanceHub applies the requested category to the side rail, shows the selected category in the evidence lane, and keeps summary and action regions visible.
  - **Outcome:** Deep-link selection matches the current tab behavior.
  - **Covers R8, R9, R12.**
- F3. Parent rotates or revisits a cached page
  - **Trigger:** Device rotates, or parent returns to Dashboard or FinanceHub through the bottom tab bar.
  - **Actors:** Parent, device
  - **Steps:** Layout geometry adapts to the new viewport, charts resize, and cached page state remains available.
  - **Outcome:** Rotation and navigation do not reset the workspace or strand chart sizing.
  - **Covers R1, R10, R12.**

### Acceptance Examples

- AE1. Wide Dashboard
  - **Covers R3, R4, R5, R6.**
  - **Given:** A landscape tablet viewport with the adult app in light theme.
  - **When:** Dashboard is opened.
  - **Then:** The status band, position summary, action queue, and evidence lane are visible without phone-style full-width stacking, and existing cards retain their data and interaction behavior.
- AE2. Wide FinanceHub deep link
  - **Covers R7, R8, R9.**
  - **Given:** A large touch-screen viewport and a finance URL with a non-default `tab` query.
  - **When:** FinanceHub is opened.
  - **Then:** The side rail selects the requested category and the evidence lane shows that category's content while summary and action regions remain available.
- AE3. Phone baseline
  - **Covers R1, R12, R13.**
  - **Given:** A phone viewport below the wide-layout threshold.
  - **When:** Dashboard or FinanceHub is opened.
  - **Then:** The existing mobile layout and bottom navigation behavior are present with no wide rail, and any newly introduced controls meet the 44×44px floor.
- AE4. Orientation and theme continuity
  - **Covers R10, R12, R14, R15.**
  - **Given:** A finance page is open in dark theme and the device rotates between portrait and landscape.
  - **When:** Layout geometry changes.
  - **Then:** Charts resize correctly, KeepAlive state survives, token-driven theme colors persist, and overlays are not clipped by wide-layout containers.

### Success Criteria

- The wide workspace shows summary, action, and evidence information in parallel at 1024×768, 1280×800, and 1440×900.
- Portrait tablet at 768×1024 uses an appropriate intermediate density without reproducing the phone stack at full width.
- Phone viewports at 375×812 and 430×932 remain visually and behaviorally unchanged.
- Finance deep links, tab selection, and cached-page behavior remain consistent with the current app.
- Visual and interaction checks cover light and dark themes, landscape rotation, popup visibility, and 44×44px touch targets.

### Scope Boundaries

- Child learning layouts and child design tokens are outside this plan.
- App shell navigation changes beyond FinanceHub's category rail are outside this plan; the existing adult bottom tab bar remains.
- New finance metrics, new business rules, API changes, database changes, and backend work are outside this plan.
- Replacing existing cards with a traditional PC-style data table is outside this plan.
- Introducing a shared workspace-slot framework or making Dashboard a finance category is deferred.
- ECharts option/data transformations and AI finance behavior are outside this plan.

### Dependencies / Assumptions

- Existing Dashboard and FinanceHub cards can be rearranged through layout changes without changing their data contracts.
- Existing `?tab=` synchronization can continue to define active finance category behavior on wide layouts.
- Existing `vue-echarts autoresize` behavior is sufficient once chart hosts have explicit nonzero block dimensions in the wide grid.

---

## Planning Contract

- Product Contract preservation: Product Contract unchanged.

### Key Technical Decisions

- KTD1. Progressive DOM wrappers and CSS grid areas, not a new workspace framework (session-settled: user-directed — chosen over a shared workspace-slot framework and a navigation-first master-detail workspace: preserves current routes, cards, cached pages, and mobile behavior). Governs R1, R4, R7, R12.
- KTD2. Deliver the full wide workspace in one pass (session-settled: user-directed — chosen over a measure-and-charts-only slice: the requested outcome needs summary, action, and evidence visible together). Governs R3, R7, R8, R9.
- KTD3. Use viewport CSS rules inside the two pages for shell-level bands, with a documented 768–1023px intermediate band and full lanes at 1024px and above. Use card and chart host containment for interior density. Avoid JS viewport state and avoid changing the global shell width. Governs R2, R3.
- KTD4. Use a custom accessible button-list rail at wide widths and keep the existing mobile `van-tabs`. Both controls bind to one `activeTab`; one panel tree stays mounted. The installed Vant 4.10.2 tab components do not provide the required tab semantics or keyboard behavior, so do not rotate tabs with CSS. Governs R7, R8, R12, R13.
- KTD5. Treat lanes as layout areas that render existing cards and existing finance panels. Do not create a unified action-queue store or normalize card data. FinanceHub summary and action regions reuse existing dashboard information through presentational wrappers backed by existing stores and cards. Governs R4, R6, R9, R11.
- KTD6. Give wide chart hosts explicit stable block dimensions and keep `autoresize`, existing data processing, and existing theme observation. If a reused chart has a hard-coded visible title, add an i18n-provided label before using it in the new lane. Governs R10, R11, R14, R15.
- KTD7. Keep wide containers free of `transform` and `overflow:hidden` where Vant overlays live; teleport moved overlays when clipping is observed or when a transformed ancestor is introduced. New rail and lane controls get explicit 44×44px hit areas. Governs R13, R14, R15.

### High-Level Technical Design

The workspace is a page-level enhancement. The shell, bottom navigation, router, and stores remain unchanged. Each page wraps its existing content in a responsive layout region that has a phone path, an intermediate-density path, and a full wide path.

```mermaid
flowchart TB
  A[Adult finance page] --> B{Viewport band}
  B -->|< 768px| C[Existing phone stack]
  B -->|768-1023px| D[Capped single column with paired cards]
  B -->|>= 1024px| E[Wide workspace grid]
  E --> F[Status band]
  E --> G[Persistent summary]
  E --> H[Action queue]
  E --> I[Evidence lane]
  G --> J[Existing cards and data contracts]
  H --> J
  I --> K[Existing panels and chart components]
```

Finance category selection has one owner. The side rail on wide screens and the tab header on phones only present `activeTab`; they must not create a second selection state. Query keys such as `focus` survive category changes.

```mermaid
flowchart LR
  A[route.query.tab] --> B[applyQueryTab]
  B --> C[activeTab]
  D[Mobile tabs] --> C
  E[Wide side rail] --> C
  C --> F[One panel tree]
  C --> G[router.replace preserving other query keys]
  H[onActivated] --> B
```

### Assumptions

- Existing cards tolerate being placed inside CSS grid areas without a reset of their local data or visibility state.
- Existing dashboard store data already exposes the trend and allocation values needed by any wide evidence-lane charts.
- The wide side rail can be implemented with a custom button list without adding a Vant version or changing auto-import configuration.
- Runtime viewport checks remain the source of truth for breakpoint activation; no device-model detection is needed.

### Risks & Dependencies

- Vant 4.10.2 `van-tabs` cannot render as a vertical rail, and its sidebar lacks the required tab semantics and keyboard behavior; use a custom accessible button-list rail.
- Dashboard and FinanceHub use bare KeepAlive with name-based inclusion and a first-`onActivated` skip; adding transitions or route-path keys can break cached pages.
- Dashboard cards self-gate visibility and some lazy-load on first expand; lanes must not force eager loading.
- FinanceHub `?tab=` is two-way URL state and `focus` is a second query key used by liability panel scrolling.
- Chart hosts with percentage-height chains or viewport-based heights can collapse or stay stale under grid and rotation changes.
- Wide grid/rail containers can introduce overlay clipping or fixed-position mismatch; visual checks are required.
- `.van-button--small` is 36px globally, so new rail and lane controls need explicit 44px minimums.

---

## Implementation Units

### U1. Define responsive geometry and layout hooks

- **Goal:** Establish the page-level breakpoint bands, measured content cap, and stable semantic layout hooks used by both finance pages.
- **Requirements:** R1, R2, R3, R12, R13.
- **Dependencies:** None.
- **Files:**
  - `frontend/apps/main/src/style.css`
  - `frontend/apps/main/src/pages/DashboardPage.vue`
  - `frontend/apps/main/src/pages/FinanceHubPage.vue`
  - `frontend/apps/main/src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts`
- **Approach:**
  1. Add a documented adult workspace measure and breakpoint tokens in the main app stylesheet only if both pages consume the same values.
  2. Wrap page content with a fluid capped container that uses `max-width` plus padding, not `width: 100%` plus horizontal margins.
  3. Define card and chart host containment contexts so interior density follows the capped column and wide lanes rather than the raw viewport.
  4. Add semantic class or data hooks for status, summary, actions, rail, and evidence regions without duplicating card content.
  5. Keep the phone path and bottom safe-area padding unchanged.
  6. Add a source-level regression spec for the breakpoint bands, cap, containment hooks, lane hooks, and 44px rail targets.
- **Execution note:** Add the regression assertions before changing page markup so the intended contract fails first.
- **Patterns to follow:** `frontend/apps/main/src/pages/AssetAnalyticsPage.vue` tablet grid, `frontend/apps/main/src/style.css` semantic tokens, `frontend/apps/main/src/pages/__tests__/BabyLearningLayoutRegression.test.ts` source-level assertions.
- **Test scenarios:**
  - Given 375×812, the regression contract keeps the phone path active and does not require wide lane hooks to be visible.
  - Given 768×1024, the regression contract requires an intermediate-density rule and a capped content measure.
  - Given 1024×768 or wider, the regression contract requires the wide workspace grid and rail hooks.
  - Given a new rail control, the regression contract requires at least 44×44px effective hit area.
  - Card and chart hosts declare containment and interior density rules for capped single-column and wide-lane contexts.
- **Verification:** Both pages render with no horizontal overflow at all six target viewports, and the shared tokens or page-local rules are referenced consistently.

### U2. Build the Dashboard wide workspace lanes

- **Goal:** Reorganize existing Dashboard cards into status, summary, action, and evidence areas without changing card behavior.
- **Requirements:** R4, R5, R6, R10, R11, R12.
- **Dependencies:** U1.
- **Files:**
  - `frontend/apps/main/src/pages/DashboardPage.vue`
  - `frontend/apps/main/src/i18n/locales/en-US.ts`
  - `frontend/apps/main/src/i18n/locales/zh-CN.ts`
  - `frontend/apps/main/src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts`
- **Approach:**
  1. Keep `OverviewStatCard` as the status and primary summary anchor and preserve `.hero-section` for guide selectors.
  2. Place `SmartRemindersCard`, `PendingApprovalsSection`, `ManifestoDashboardCard`, `FinanceCoachCard`, and `FocusTop3Card` in the action area only when their existing gates are true.
  3. Place `DashboardNarrativeCard` and `LiteracyStatusCard` in the evidence area, preserving `literacyStatusRef` and refresh behavior.
  4. Add wide evidence-lane chart presentation using existing dashboard trend/allocation data and existing chart components only where those values are already loaded.
  5. Add i18n keys for any new lane heading; do not add new metric text.
  6. Preserve skeleton, empty, pull-refresh, and step-guide flows with compact placeholders inside the existing lane regions; do not wrap the shared loading branch in one lane or duplicate the hero card.
  7. Keep `FocusTop3Card` internal tabs, data loading, and view-all links unchanged.
- **Execution note:** Verify card gating and lazy expansion before polishing grid placement.
- **Patterns to follow:** Existing Dashboard card self-gating, `OverviewStatCard` drill-down links, `FocusTop3Card` finance links, adult token-only theming.
- **Test scenarios:**
  - **Covers AE1.** At 1024×768, the status band, summary, action, and evidence areas are present and the existing hero links remain clickable.
  - With a flag-disabled coach or narrative card, its lane slot disappears without leaving an empty labeled panel that implies missing data.
  - During skeleton or empty states, each wide lane shows a compact placeholder without duplicating the hero card or hiding the grid.
  - At 1024×768, `FocusTop3Card` remains in the action area and its internal tabs, data loading, and view-all links work as before.
  - Expanding a previously collapsed action card still triggers only its existing lazy load.
  - Returning to Dashboard through the bottom tab bar preserves the same cards and does not remount the hero.
  - At 375×812, the phone card order and interactions remain unchanged.
- **Verification:** Card presence, gating, lazy loading, navigation targets, and refresh refs behave as before in both layouts.

### U3. Build the FinanceHub wide side rail and preserve query state

- **Goal:** Present finance categories as a wide side rail while keeping one active category state and the existing URL contract.
- **Requirements:** R7, R8, R9, R12, R13, R15.
- **Dependencies:** U1.
- **Files:**
  - `frontend/apps/main/src/pages/FinanceHubPage.vue`
  - `frontend/apps/main/src/i18n/locales/en-US.ts`
  - `frontend/apps/main/src/i18n/locales/zh-CN.ts`
  - `frontend/apps/main/src/pages/__tests__/FinanceHubPage.spec.ts`
- **Approach:**
  1. Keep the existing mobile `van-tabs` markup as the phone baseline.
  2. Add a wide custom accessible button-list rail that reads and writes the same `activeTab`.
  3. Keep one panel tree mounted and toggle only the category header presentation.
  4. Preserve `applyQueryTab()` on mount and activation and the existing `router.replace` query sync, including `focus` and other query keys.
  5. At wide widths, render the rail with `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, roving tabindex, and arrow/Home/End handlers. Keep the phone tab header out of the accessibility tree and associate the shared panel region with the selected rail item.
  6. Add a wide summary region from the existing overview drill-down data and debt-wish hint already present on FinanceHub, and an action region that mounts `SmartRemindersCard` with its existing summary-on-mount and expand-to-load behavior; do not reintroduce the removed FinanceHub overview card or create a queue store.
  7. Add i18n keys for any new rail group or region heading.
- **Execution note:** Start by extending the `?tab=` unit test with `router.replace`, activation, and `focus` preservation.
- **Patterns to follow:** `FinanceHubPage.vue` current `activeTab` watchers, Vant sidebar auto-import, `OverviewStatCard` and `SmartRemindersCard` existing data contracts.
- **Test scenarios:**
  - **Covers AE2.** Opening `/finance?tab=liabilities` at 1280×800 selects liabilities in the rail and shows the liabilities panel in the evidence area.
  - Clicking a wide rail item updates `activeTab` and preserves unrelated query values such as `focus`.
  - At 1280×800, the summary region exposes the existing overview drill-down links and debt-wish hint, while the action region loads reminders only when expanded.
  - Returning from a finance detail page re-applies the URL-selected tab on activation.
  - The phone viewport shows the existing `van-tabs` and no duplicate category rail.
  - All rail items expose at least 44×44px touch targets.
  - At wide widths, the rail is the only finance category navigation exposed to assistive technology, focus moves with arrow/Home/End keys, and the panel region is associated with the selected rail item.
- **Verification:** Deep links, rail clicks, cached reactivation, and query preservation all resolve to the same panel without duplicate panel trees.

### U4. Stabilize wide chart containers and evidence visuals

- **Goal:** Keep chart and allocation visuals readable and correctly sized across wide layouts and rotation.
- **Requirements:** R10, R11, R14, R15.
- **Dependencies:** U1, U2, U3.
- **Files:**
  - `frontend/apps/main/src/components/charts/TrendLineChartSimple.vue`
  - `frontend/apps/main/src/components/charts/AllocationPieChart.vue`
  - `frontend/apps/main/src/pages/DashboardPage.vue`
  - `frontend/apps/main/src/i18n/locales/en-US.ts`
  - `frontend/apps/main/src/i18n/locales/zh-CN.ts`
  - `frontend/apps/main/src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts`
- **Approach:**
  1. Use existing chart components and existing dashboard store data; do not alter ECharts options or data transformations.
  2. Give chart hosts explicit stable block heights through the wide grid and avoid percentage-height chains that collapse.
  3. Replace any hard-coded visible chart title with an i18n-provided label before reusing that chart in a new lane.
  4. Preserve `autoresize` and existing dark-theme observation or scoped theme rules.
  5. Add regression assertions that each wide chart host has an explicit nonzero block height in the wide grid and that existing chart option logic is unchanged.
- **Patterns to follow:** `vue-echarts autoresize`, existing `MutationObserver` theme handling, adult CSS tokens.
- **Test scenarios:**
  - At 1024×768, each chart host has an explicit nonzero block height and its canvas receives nonzero width and height inside the evidence lane.
  - Rotating from 1024×768 to 768×1024 and back updates chart dimensions without remounting the page.
  - In dark theme, chart labels and background use existing theme mechanisms with no inline color overrides.
  - Any visible chart title resolves from both locale files.
- **Verification:** Charts remain readable and correctly sized in light and dark themes after orientation changes and tab round trips.

### U5. Protect overlays, fixed controls, and touch targets

- **Goal:** Prevent the new wide containers from clipping overlays or shrinking interactive controls.
- **Requirements:** R1, R13, R14, R15.
- **Dependencies:** U1, U2, U3.
- **Files:**
  - `frontend/apps/main/src/pages/DashboardPage.vue`
  - `frontend/apps/main/src/pages/FinanceHubPage.vue`
  - `frontend/apps/main/src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts`
- **Approach:**
  1. Avoid `transform` and `overflow:hidden` on new grid, rail, and lane containers unless a teleport path is proven.
  2. Audit moved Vant popups, action sheets, dialogs, and pickers; add `teleport="body"` where they sit under a transformed or clipping ancestor.
  3. Preserve step-guide anchors such as `.hero-section` and verify guide spotlight positions at wide widths.
  4. Give rail buttons, lane controls, and any compact controls explicit 44×44px minimum hit areas.
  5. Check viewport-fixed filter bars and floating action buttons against the capped lane geometry so they do not span unrelated empty space or cover the bottom tab bar.
- **Patterns to follow:** `docs/solutions/ui-bugs/action-sheet-clipped-in-transformed-container.md`, existing body-teleported guide overlays, `StatusSummaryGrid.vue` 44px target precedent.
- **Test scenarios:**
  - Opening an existing action sheet from a wide rail or lane shows it visibly and accepts clicks.
  - The step guide still locates the hero anchor and positions its spotlight correctly at 1280×800.
  - A compact rail or lane control remains clickable with a 44×44px hit area.
  - A fixed filter bar or floating action button stays within the relevant content region and does not cover the bottom tab bar.
  - Dark theme remains token-driven after overlay open and close.
- **Verification:** Overlays are visibly clickable, guide anchors resolve, and touch targets meet the floor in both themes.

### U6. Add responsive behavioral verification

- **Goal:** Prove the workspace works across viewport, theme, state, and navigation transitions.
- **Requirements:** R1, R2, R8, R10, R12, R13, R14, R15.
- **Dependencies:** U1, U2, U3, U4, U5.
- **Files:**
  - `frontend/apps/main/src/pages/__tests__/FinanceHubPage.spec.ts`
  - `frontend/apps/main/src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts`
  - `tests/e2e/adult-finance-workspace.spec.ts`
- **Approach:**
  1. Extend unit coverage for `?tab=`, `focus` preservation, rail selection, cached activation, and layout regression hooks.
  2. Add an E2E spec that sets viewport sizes at 375×812, 430×932, 768×1024, 1024×768, 1280×800, and 1440×900.
  3. Cover light and dark themes, portrait-to-landscape rotation, deep-link entry, tab-to-detail-to-back, chart resize, overlay visibility, and horizontal-overflow checks.
  4. Keep assertions on behavior and semantics rather than pixel-perfect styling.
- **Execution note:** Run the focused unit specs while implementing each unit; reserve the full viewport matrix for the final verification pass.
- **Patterns to follow:** `tests/e2e/ai-chat-mobile.spec.ts` viewport setting, `tests/e2e/cluster-knowledge-map.spec.ts` responsive checks, existing Vitest finance page spec.
- **Test scenarios:**
  - **Covers AE3.** Phone viewports show the original tab header, bottom tab bar, and no wide rail.
  - **Covers AE1 and AE4.** Wide viewports show lanes, preserve theme tokens, and expose no horizontal scroll.
  - **Covers AE2.** Deep-link entry selects the correct rail item and panel at 1280×800 and after rotation.
  - Cached tab return preserves the selected category and does not remount the page.
  - Charts resize after a real viewport change.
  - Any overlay opened from a wide lane is visible and clickable.
- **Verification:** The full viewport matrix passes in both themes and no unit relies only on source-text assertions for behavior.

---

## Verification Contract

| Gate | Command or check | Applies to | Done signal |
|---|---|---|---|
| Main app lint | `cd frontend/apps/main && pnpm lint` | U1-U6 | No lint errors in touched files |
| Main app typecheck | `cd frontend/apps/main && pnpm typecheck` | U1-U6 | No type errors; confirm the app config is actually checked |
| Focused unit tests | `cd frontend/apps/main && pnpm exec vitest run src/pages/__tests__/FinanceHubPage.spec.ts src/pages/__tests__/FinanceWorkspaceLayoutRegression.test.ts` | U1-U3, U6 | Exactly two test files run and all focused tests pass |
| Frontend workspace lint | `cd frontend && pnpm -r lint` | All units | No lint errors |
| Frontend workspace typecheck | `cd frontend && pnpm -r typecheck` | All units | No type errors |
| Frontend workspace tests | `cd frontend && pnpm -r test:run` | All units | All tests pass |
| Production build | `cd frontend && pnpm -r build` | All units | Build completes |
| E2E viewport matrix | `cd tests && pnpm exec playwright test --config=playwright.config.ts --project=chromium e2e/adult-finance-workspace.spec.ts` with the adult app running at `http://localhost:5173` | U6 | All six viewports pass in light and dark themes |
| Visual check | Add adult-app visual projects for 768×1024, 1024×768, 1280×800, and 1440×900 against `http://localhost:5173` and run them with the project's Playwright setup from `tests/` | U2-U5 | No unexpected layout regressions in reviewed screenshots at the four wide viewports |

The typecheck gate must use the app config, not a no-op references-only root config. If the command reports success without checking app sources, fix the verification invocation before treating the gate as passed.

---

## Definition of Done

- All six implementation units are complete and their U-IDs remain stable.
- R1-R15 are satisfied without changing the product scope or stable IDs.
- Phone layouts at 375×812 and 430×932 are unchanged in navigation, card order, and interaction.
- Full wide lanes are present at 1024×768, 1280×800, and 1440×900; 768×1024 uses the documented intermediate density.
- FinanceHub `activeTab`, `?tab=`, `focus` preservation, and cached reactivation work from rail, tab header, deep link, and detail return.
- Existing dashboard cards keep their gating, lazy loading, navigation targets, and refresh refs.
- Charts resize after real orientation changes and preserve existing data processing and theme behavior.
- Overlays are visible and clickable from wide lanes; no new clipping or fixed-position mismatch remains.
- All new interactive controls meet 44×44px effective touch targets.
- No inline color overrides, no new UI framework, no Tailwind, no Options API, and no `any`, `@ts-ignore`, or `@ts-expect-error` were introduced.
- Only touched files were formatted.
- Abandoned experimental code, temporary debug hooks, and dead scaffolding are removed from the diff.
- Every Verification Contract gate has been executed and its result recorded.

---

## Sources / Research

- `docs/plans/2026-11-30-2023-feat-adult-finance-workspace-plan.md` — original requirements-only plan enriched in place.
- `docs/ideation/2026-11-30-responsive-layout-upgrade-ideation.html` — ideation source for the adult finance workspace direction.
- `/tmp/compound-engineering-501/ce-brainstorm/adult-finance-workspace/grounding.md` — machine-local quote sheet from brainstorming; missing file later is not a blocker.
- `/tmp/compound-engineering-501/ce-plan-research/16083d2b/repo-research.md` — machine-local implementation pattern research with file and test guidance.
- `/tmp/compound-engineering-501/ce-plan-research/16083d2b/learnings.md` — machine-local institutional learnings on KeepAlive, tokens, overlays, and responsive QA.
- `/tmp/compound-engineering-501/ce-plan-research/16083d2b/spec-flow.md` — machine-local flow and edge-case analysis.
- `/tmp/compound-engineering-501/ce-brainstorm-visual/adult-finance-workspace/screens/001-finance-workspace.html` — machine-local text-vs-visual probe showing the selected region composition. The probe is disposable; this plan governs any disagreement.
- `docs/solutions/best-practices/main-app-ui-design-patterns-2026-08-03.md` — adult dashboard and FinanceHub component conventions.
- `docs/solutions/ui-bugs/action-sheet-clipped-in-transformed-container.md` — verified Vant overlay clipping failure mode.
- `docs/solutions/ui-bugs/dark-mode-inline-style-specificity-2026-05-30.md` — token-driven theming constraint.
- `frontend/AGENTS.md` and `frontend/apps/main/AGENTS.md` — active frontend and adult-app rules.
