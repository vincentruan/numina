# Learning Universe Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the four knowledge-map tabs with a single pan/zoom knowledge universe whose navigation is subject → domain → topic → stage, with client-side topic search.

**Architecture:** Extend the existing DOM-rendered atlas (`features/knowledge-atlas`) with a fourth level and a camera-driven transform layer; replace `LearningMapPage.vue`'s tab shell with an atlas-only shell; delete the ocean/list/graph component subtree and their tests. The taxonomy index is already client-side, so search is a pure filter of it.

**Tech Stack:** Vue 3 + TypeScript + Vant 4 + Vitest (`happy-dom`) + the repo's hand-rolled `runtime.mjs` DOM renderer.

**Spec:** `docs/superpowers/specs/2026-12-21-learning-universe-consolidation-design.md`

## Global Constraints

- Only one knowledge-map entry: `/learning` renders the universe for **every** `view` value; the home entry `/learning?view=atlas` keeps working.
- Navigation is `subject → domain → topic → stage`; query: `view=atlas&subject=<raw>&domain=<raw-or-__other__>&topic=<id>&stage=<n>`.
- Domain query values are raw Title-Case strings (Vue Router encodes them); empty domain → `__other__`.
- Stage level keeps its existing **3-per-page pagination**; subject/domain/topic levels have none. Rendering 4–5 stages on one page crashes today (`stageAnchors` only defines 1–3).
- R12 telemetry contract stays `max_zoom_level` 0|1|2 (stage reports 2); no backend changes.
- `redirect_slashes=False` and no trailing slashes in URLs; no new API endpoints.
- Bigint fields remain strings; this plan adds none.
- Format only files touched; never run a formatter over a whole module.

## Review Focus

These are the inputs most likely to break in real use; each is pinned by a test in the task that owns the code:

1. **4–5 stages for one topic** → must paginate 3 per page, never throw. Pinned: Task 3 runtime test.
2. **Direct `/learning?view=ocean|list|graph` and `?new=<topic>` deep links** → must render the atlas and resolve the topic. Pinned: Task 8 page tests.
3. **Empty/odd domains (`""`, `Grammar & Punctuation`)** → query round-trips and no-domain bucket is `__other__`. Pinned: Task 2 adapter tests + Task 8 deep-link tests.
4. **Late responses after navigating levels** → must not overwrite the current level. Pinned: existing race test in Task 2 + Task 5 level-change test.
5. **Pan/zoom gestures versus taps and keyboard users** → a tap still activates; a drag or pinch never fires an activation; Escape/focus/list fallback still work. Pinned: Tasks 6–7 runtime tests.
6. **Search with 1,590 index rows and CJK/& text** → local filtering is debounced, result deep-links to a real topic. Pinned: Task 8 tests.

---

### Task 1: Level model and domain snapshot adapter

**Files:**
- Modify: `frontend/apps/child/src/features/knowledge-atlas/types.ts`
- Modify: `frontend/apps/child/src/features/knowledge-atlas/adapter.ts`
- Test: `frontend/apps/child/src/features/knowledge-atlas/knowledgeAtlas.test.ts`

**Interfaces:**
- Consumes: `TopicIndexRow` from `@/api/learning` (`id`, `subject`, `domain`, `name`, `name_zh`, `age_group`).
- Produces: `Level = 'A'|'B'|'C'|'D'`; `AtlasSnapshot.domain?: string`; `domainNodeId(domain: string): string` returning `domain:<raw>`; `buildDomainSnapshot(subject, title, rows: readonly AtlasTopicRow[], t, edges?)`: groups rows by `row.domain ?? '__other__'` in first-appearance order, one node per domain with `artwork: subject-<key>` (fall back to no artwork for unknown subjects), `progress: mastered/total` per domain, `edges` between domains derived from supplied topic edges *only* when both endpoints' domains differ and are present; returns `{ key: 'atlas:B:<subject>', level: 'B', title, subject, nodes, edges, progress }`. `buildTopicSnapshot` key becomes `atlas:C:<subject>:<domain>` and accepts a domain field; `buildStageSnapshot` key becomes `atlas:D:<topicId>` and level `'D'`.

- [ ] **Step 1: Write failing tests** in the adapter `describe` block of `knowledgeAtlas.test.ts`:
  - `buildDomainSnapshot('mathematics','数学', rows with domains 'fractions','fractions',null and mastered states, t)` → node ids `['domain:fractions','domain:__other__']`, labels/counts correct, progress `{done:1,total:3,label:...}`, `artwork: 'subject-math'` where applicable.
  - `buildTopicSnapshot(..., domain='fractions')` → `snapshot.level === 'C'` and `snapshot.domain === 'fractions'`.
  - `buildStageSnapshot(...)` → `snapshot.level === 'D'`.
  - `domainNodeId('Grammar & Punctuation') === 'domain:Grammar & Punctuation'`.
- [ ] **Step 2:** Run `cd frontend/apps/child && pnpm test:run src/features/knowledge-atlas/knowledgeAtlas.test.ts`; expect compile failures for the missing exports.
- [ ] **Step 3:** Implement the exports and key/level changes in `types.ts` and `adapter.ts`. Keep `MASTERED`/`LOCKED` logic unchanged; never invent counts.
- [ ] **Step 4:** Run the same test file; expect PASS (existing B/C tests must be updated in the same file to the new level/key before this passes).
- [ ] **Step 5:** Commit: `git add frontend/apps/child/src/features/knowledge-atlas/{types.ts,adapter.ts,knowledgeAtlas.test.ts} && git commit -m "feat(atlas): add domain level to snapshot model"`

---

### Task 2: Route-driven A→B→C→D state machine

**Files:**
- Modify: `frontend/apps/child/src/features/knowledge-atlas/useKnowledgeAtlas.ts`
- Test: `frontend/apps/child/src/features/knowledge-atlas/knowledgeAtlas.test.ts` (data-loading `describe`)

**Interfaces:**
- Consumes: Task 1's types/builders.
- Produces: `useKnowledgeAtlas()` with `query` accepting `{subject?:unknown; domain?:unknown; topic?:unknown; stage?:unknown}`; `level` is `A` (no subject), `B` (subject only), `C` (subject+domain), `D` (subject+domain+topic). `pushLevel(subject, domain='', topic='', stage=null)` pushes `/learning` with `view=atlas` plus present keys. `activate(id)` accepts `domain:<raw>` on B, `topic:<id>` on C, `stage:<topic>:<n>` on D. `syncFromQuery` re-reads `domain` as raw string, `__other__` preserved. `currentDomain`, `currentTopicId`, and the loaded `topicIndex: TopicIndexRow[]` are exposed (the page feeds the search box from it). Late responses still checked against `requestGeneration`.

- [ ] **Step 1:** Update the data-loading tests to the 4-level contract:
  - `syncFromQuery({subject:'mathematics'})` → level B, nodes are `domain:<domain>` for each distinct domain in topic rows (including `domain:__other__`).
  - `syncFromQuery({subject:'mathematics',domain:'Addition'})` → level C, node ids are the topics of that domain only, `progress` counts those topics.
  - `syncFromQuery({subject:'mathematics',domain:'Addition',topic:'topic-2'})` → level D, stages from real questions.
  - `activate('domain:Addition')` on B pushes `{path:'/learning',query:{view:'atlas',subject:'mathematics',domain:'Addition'}}`; a `topic:` id on B is rejected.
  - `syncFromQuery({subject:'mathematics',domain:'Grammar & Punctuation'})` round-trips the raw value into `snapshot.domain`.
  - Keep the existing "late response" test, updated so the superseded location now includes `domain`.
- [ ] **Step 2:** Run the test file; expect FAIL (old 3-level behavior).
- [ ] **Step 3:** Implement: add `currentDomain` ref; change `level` computed; derive `topicRows` filtered by subject **and domain**; derive `domainRows` from `topicIndex`; build `snapshot` with `buildDomainSnapshot` on B; `loadSubject` remains but now loads details for the subject (edges used by C); `loadTopic` unchanged; `syncFromQuery`/`pushLevel`/`activate` updated to 4 levels. Use `row.domain || '__other__'` everywhere.
- [ ] **Step 4:** Run the test file; expect PASS.
- [ ] **Step 5:** Commit: `git commit -m "feat(atlas): drive four-level navigation from the route"`

---

### Task 3: Stage-level pagination guards in layout/runtime

**Files:**
- Modify: `frontend/apps/child/src/features/knowledge-atlas/layout.mjs`
- Modify: `frontend/apps/child/src/features/knowledge-atlas/runtime.mjs`
- Test: `frontend/apps/child/src/features/knowledge-atlas/knowledgeAtlas.test.ts` (DOM `describe`)

**Interfaces:**
- Consumes: Task 1's `level: 'D'`.
- Produces: `atlasLayout(level,...)` supports `'D'` with the current stage behavior and `capacity=3`; `mountKnowledgeAtlas` detects `level==='D'` with >3 nodes and renders only `nodes.slice(page*3,page*3+3)` in `stageMarkup`, with the existing `nka-pages` controls; handlers receive the same stage ids. `stageAnchors` may retain 1–3 positions only.

- [ ] **Step 1:** Add a failing DOM test: mount a `level:'D'` snapshot with 5 stages; assert `host.querySelectorAll('[data-action=\"node\"]').length === 3`, the `nka-pages` control exists, clicking `next` shows the other 2, and no exception is thrown. Also assert a 3-stage snapshot renders all 3 with no pager.
- [ ] **Step 2:** Run the test file; expect FAIL (current code renders 5 and throws on `a[3].x`).
- [ ] **Step 3:** Update `layout.mjs` (`level === 'D'` treated as stage) and `runtime.mjs` (`draw` slices stage nodes to 3, `onClick` prev/next only redraws within D). Leave `stageMarkup` and `stageAnchors` untouched.
- [ ] **Step 4:** Run the test file; expect PASS.
- [ ] **Step 5:** Commit: `git commit -m "fix(atlas): keep stage pagination to avoid 4+ stage crash"`

---

### Task 4: Camera transform and pointer/wheel/pinch gestures in runtime

**Files:**
- Modify: `frontend/apps/child/src/features/knowledge-atlas/runtime.mjs`
- Modify: `frontend/apps/child/src/features/knowledge-atlas/atlas.css`
- Test: `frontend/apps/child/src/features/knowledge-atlas/knowledgeAtlas.test.ts` (DOM `describe`)

**Interfaces:**
- Consumes: existing `mountKnowledgeAtlas(host, snapshot, handlers)`; new handlers optional `onZoom?: (level:0|1|2)=>void`, `onInteract?: ()=>void`.
World layout is part of this task: `atlasLayout` lays out **every** node for levels A/B/C in world coordinates with **no pagination** (no `capacity` paging, pager control renders only for level D). A 75-topic domain renders all 75 topics under the camera. `edgeMarkup` renders topic dependency edges at level **C** (they live on `buildTopicSnapshot`; level B carries none).
- Produces: a `.nka-camera` wrapper inside `.nka-content` with CSS transform `translate(px,px) scale(n)`; exported pure helpers `clampScale(value:number):number` (clamp 0.6–2.2) and `zoomAt(camera:{x,y,scale}, factor:number, cx:number, cy:number): {x,y,scale}` (keep the point under `(cx,cy)` fixed). Mounted controller exposes `zoomBy(factor)` and `resetCamera()` for tests. Pointer drag pans only when movement exceeds 6px; a sub-threshold pointerup still lets `click` activate. Touch pinch calls `zoomAt` with the two-finger midpoint; wheel zooms with `preventDefault`. `prefers-reduced-motion` disables animation but not interaction. All listeners removed in `destroy()`.

- [ ] **Step 1:** Add failing DOM tests with `sizedHost()`:
  - `zoomAt({x:0,y:0,scale:1}, 2, 100, 100)` keeps `(100,100)` fixed: new scale 2 and translation `(-100,-100)`.
  - `clampScale(99) === 2.2` and `clampScale(0.01) === 0.6`.
  - A pointerdown→pointermove(20px)→pointerup on the host does **not** call `activate`; a plain click on a node still does.
  - `controller.zoomBy(1.5)` changes `.nka-camera` `style.transform` to include `scale(1.5)`.
  - `onInteract` fires on a completed drag; `onZoom` fires from `controller.zoomBy`.
  - A level-C snapshot with 10 topics renders all 10 node buttons and **no** `.nka-pages` control; a level-A snapshot with 8 subjects renders all 8 (no paging at A/B/C).
  - A level-C snapshot whose nodes carry `edges` renders `.nka-edges` paths; a level-B snapshot with no edges renders no `.nka-edges`.
  - A level-D snapshot with 5 stages still shows exactly 3 node buttons plus the pager (D keeps paging).
  - After `destroy()`, dispatching wheel/pointer events does not throw and camera listeners are gone.
- [ ] **Step 2:** Run the test file; expect FAIL (exports/helpers missing).
- [ ] **Step 3:** Implement the camera wrapper and helpers. Convert `atlasLayout`'s A/B/C path to a world layout of **all** nodes (subject islands, domain regions, topic constellation) and drop the pager for those levels; keep D's fixed 600x490 stage scene with its 3-per-page pager. Re-key `edgeMarkup` to `'C'` (level B carries no edges, so `'B'` must not render them). Wrap only the node/edge/world body (not `.nka-progress`, `.nka-pages`, `.nka-cta`, `.nka-live`) so controls stay screen-fixed. Keep the existing fast-path DOM reuse for status-only updates. Pointer/touch handlers must ignore events from `button[data-action]` for panning threshold but still allow clicks. `touch-action:none` on `.nka-camera` only. Keep the existing `onPointer` hover-tilt effect and the `reduced` motion guard working alongside the new pan handling.
- [ ] **Step 4:** Run the test file; expect PASS including the existing DOM tests.
- [ ] **Step 5:** Commit: `git commit -m "feat(atlas): add pannable zoomable canvas camera"`

---

### Task 5: Level descent animation and back/pinch-out navigation

**Files:**
- Modify: `frontend/apps/child/src/features/knowledge-atlas/runtime.mjs`
- Modify: `frontend/apps/child/src/features/knowledge-atlas/KnowledgeAtlas.vue`
- Modify: `frontend/apps/child/src/features/knowledge-atlas/atlas.css`
- Test: `frontend/apps/child/src/features/knowledge-atlas/knowledgeAtlas.test.ts` (DOM `describe`)

**Interfaces:**
- Consumes: Task 4 camera; Task 2 `activate(id)` handler.
- Produces: on `controller.update(next)` where `next.key` changes, camera resets to identity before drawing the new level; on node activation the runtime calls `handlers.activate(id)` only (the host drives the route). Emits `onZoom(level)` with A=0, B=1, C=2, D=2 on level change, and `onInteract()` on tap. Adds `handlers.ascend?: ()=>void`, called on a pinch-out (two-finger spread, ratio > 1.4 — same threshold as `KnowledgeOcean.vue`) at any level below A. `KnowledgeAtlas.vue` exposes emits `zoom: [level:0|1|2]`, `interact: []`, `topic: [id:string]` (fired when the activated id starts with `topic:`), and `ascend: []`. The page maps `ascend` to its existing `onAtlasBack`, so pinch-out, the header back arrow, and Escape all ascend one level.

- [ ] **Step 1:** Add failing DOM tests:
  - `update()` with a new `key` resets camera transform to `scale(1)` before draw.
  - Activating a `domain:` node fires `activate`, `onInteract`, and `onZoom(1)`; a `topic:` node fires `onZoom(2)` and `onInteract`.
  - `onZoom(2)` also fires when entering level D.
  - A pinch-out (`touchstart` with two touches 40px apart, then `touchmove` to 80px apart) on a level-B snapshot calls `ascend` once; the same gesture on a level-A snapshot does not call `ascend`.
- [ ] **Step 2:** Run the test file; expect FAIL.
- [ ] **Step 3:** Implement event emission and camera reset in `runtime.mjs`; forward handlers in `KnowledgeAtlas.vue` via `mountKnowledgeAtlas` options and `emit`.
- [ ] **Step 4:** Run the test file; expect PASS.
- [ ] **Step 5:** Commit: `git commit -m "feat(atlas): emit zoom/interaction events on level descent"`

---

### Task 6: Client-side topic search

**Files:**
- Create: `frontend/apps/child/src/features/knowledge-atlas/AtlasSearch.vue`
- Create: `frontend/apps/child/src/features/knowledge-atlas/atlasSearch.test.ts`
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`
- Modify: `frontend/apps/child/src/i18n/locales/en-US.ts`

**Interfaces:**
- Consumes: `TopicIndexRow[]` from `@/api/learning`; `Translate` from `vue-i18n`.
- Produces: `<AtlasSearch :rows="TopicIndexRow[]" @pick="(row: TopicIndexRow) => void" />` with props `{ rows: TopicIndexRow[]; placeholder?: string }`. Debounce 150 ms. Filter case-insensitively across `name`, `name_zh`, `subject`, `domain`; empty query → no results panel. Max 20 results, each button showing topic display name + subject/domain via `domainLabel`; keyboard enter picks first result; emits the full `TopicIndexRow`.

- [ ] **Step 1:** Write failing component tests (`mount` with a local i18n instance):
  - typing `分数` returns only rows whose `name_zh` contains it; typing `Grammar &` matches the raw `&` domain.
  - clicking a result emits the whole row; Enter emits first row; empty query emits nothing and shows no result buttons.
  - 30 matches render at most 20 buttons.
- [ ] **Step 2:** Run `pnpm test:run src/features/knowledge-atlas/atlasSearch.test.ts`; expect FAIL (file missing).
- [ ] **Step 3:** Implement `AtlasSearch.vue` with Vant `van-search`/`van-empty` or native elements styled with existing atlas tokens. Use a `computed` filter over `rows`; no API call. Add i18n keys `knowledgeAtlas.searchPlaceholder`, `knowledgeAtlas.searchEmpty`, `knowledgeAtlas.searchResultSubtitle` in both locales.
- [ ] **Step 4:** Run the test file; expect PASS.
- [ ] **Step 5:** Commit: `git commit -m "feat(atlas): add local topic search with result jump"`

---

### Task 7: Rewire the page shell to atlas-only, wire search + telemetry, remove view tabs

**Files:**
- Modify: `frontend/apps/child/src/pages/learning/LearningMapPage.vue`
- Modify: `frontend/apps/child/src/router/index.ts`
- Modify: `frontend/apps/child/src/pages/learning/LearningMapPage.test.ts`
- Test: `frontend/apps/child/src/pages/learning/LearningMapPage.test.ts`

**Interfaces:**
- Consumes: Task 5 `KnowledgeAtlas` emits `zoom`/`interact`/`topic`; Task 6 `AtlasSearch`; `useMapExploration` existing API.
- Produces: page renders only the atlas body + search; `isAtlasView` always true; any `view` value (including `ocean|list|graph|''|undefined`) renders the atlas; `?new=<topic>` is normalized to `topic` on this route — **export the existing `atlasRedirectQuery` from `router/index.ts` and import it in the page** (it is currently a non-exported local helper; do not duplicate its logic). Atlas query includes `domain`; search `@pick` pushes `{view:'atlas',subject,domain: row.domain||'__other__',topic: row.id}`. `exploration.recordZoom` on `@zoom`, `recordInteraction` on `@interact`, `recordTopicSelection` on `@topic` — **`@topic` forwards the prefixed node id (`topic:<id>`), so strip the `topic:` prefix before recording** (export `topicIdFromNodeId` from `adapter.ts` or strip locally); first selection only by the composable. Since the runtime emits no `onZoom` on initial mount, seed `recordZoom` from the route's depth on entry if landing depth should be recorded. `onAtlasBack` handles all four levels: D→C (keep subject+domain, drop topic+stage), C→B (keep subject, drop domain+topic+stage), B→A (drop all), A→`router.back()`; Escape and pinch-out `ascend` route to the same `onAtlasBack`. Keep `fitAtlas`, KeepAlive listeners, `usePageLoading` increment/decrement, `exploration.flush/start`.

- [ ] **Step 1:** Replace the map-shell tests with atlas-only tests:
  - delete tab-switching tests; assert no `VanTabs` for views, no `KnowledgeOcean`/`ClusterMap`/`GraphMap`/`SubjectTabs`/preview popups in source or rendered tree.
  - mount with `mockRoute.query = {view:'ocean'}` and `{view:'list'}` and `{new:'topic-9'}` → each renders `[data-test="knowledge-atlas-page"]`; the `new` case pushes a query containing `topic:'topic-9'`.
  - mount with `{view:'atlas',subject:'mathematics',domain:'Addition',topic:'topic-2'}` → `router.replace`/`push` is not called on initial mount and the atlas receives a D-level snapshot (assert via injected `KnowledgeAtlas` stub props if needed).
  - `AtlasSearch` pick emits row → `router.push` called with `query:{view:'atlas',subject:'mathematics',domain:'Addition',topic:'topic-7'}` (domain raw string case: `'Grammar & Punctuation'`).
  - atlas `zoom` emit with 2 → `recordMapExploration` called with `max_zoom_level:2` after flush; `topic` emit → `topic_selected:true`.
  - keep the existing listener registration/KeepAlive tests; update the "clears deep-link keys when switching to map view" test into "no view switch exists".
  - keep the `--van-tabbar-height` contract test and layout CSS test.
- [ ] **Step 2:** Run the test file; expect FAIL (old three-view shell still present).
- [ ] **Step 3:** Rewrite `LearningMapPage.vue`: remove `van-tabs`, `van-tab`, `KnowledgeOcean`, `ClusterMap`, `GraphMap`, `SubjectTabs`, previews, `viewMode`, ocean/list state/functions, `mapItems` load path, recommendation card, and `refreshRecommendations` from this page. Keep atlas-only `onMounted/onActivated/onDeactivated/onUnmounted` flow; add `<AtlasSearch :rows="atlasState.topicIndex" @pick="onSearchPick" />` (the composable's exposed `topicIndex`, from Task 2). Update `router/index.ts`: reuse `atlasRedirectQuery` for the `ocean-3d` legacy route and normalize any `/learning` view value in the page itself.
- [ ] **Step 4:** Run the test file; expect PASS.
- [ ] **Step 5:** Commit: `git commit -m "feat(learning): consolidate map shell to searchable universe"`

---

### Task 8: Delete the retired view subtree and update i18n

**Files:**
- Delete (and their specs): `frontend/apps/child/src/components/learning/KnowledgeOcean.vue`, `ClusterMap.vue`, `GraphMap.vue`, `SubjectTabs.vue`, `ContinentFog.vue`, `DomainSection.vue`, `ClusterTerritory.vue`, `PathOverlay.vue`, `PrerequisiteGuidance.vue`, `TopicConstellation.vue`, `TopicGrid.vue`, `TopicNode.vue`; `ClusterMap.test.ts`, `SubjectTabs.test.ts`, `ClusterTerritory.test.ts`, `ContinentFog.test.ts`, `DomainSection.test.ts`, `TopicGrid.test.ts`, `PrerequisiteGuidance.test.ts`, `TopicNode.test.ts`, `KnowledgeOcean.test.ts`.
- Delete if no remaining importer after Task 7: `frontend/apps/child/src/composables/useClusterTerritories.ts`, `frontend/apps/child/src/utils/masteryStatus.ts`, and the map-only exports of `frontend/apps/child/src/data/continentThemes.ts` (keep castle-related exports and its test green).
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`, `en-US.ts` (remove keys used only by deleted views; keep `knowledgeAtlas.*`, `learning.ocean.*` may be removed if no importer).

**Interfaces:**
- Consumes: Task 7 page no longer imports these files.
- Produces: no dead imports, no orphaned tests, build passes.

- [ ] **Step 1:** Search for importers: `grep -R "KnowledgeOcean\|ClusterMap\|GraphMap\|SubjectTabs\|TopicNode\|useClusterTerritories\|masteryStatus" frontend/apps/child/src --include=*.vue --include=*.ts` and confirm only their own specs remain.
- [ ] **Step 2:** Delete the files listed above; remove only i18n keys whose `t('...')` callers are gone (verify with grep per key).
- [ ] **Step 3:** Run `cd frontend/apps/child && pnpm test:run` and `pnpm typecheck`; expect PASS (no orphaned imports).
- [ ] **Step 4:** Commit: `git commit -m "chore(learning): remove retired ocean/list/graph views"`

---

### Task 9: Browser verification of the finished flow

**Files:** none (verification only; fix any discovered defect in the task that owns it)

**Interfaces:**
- Consumes: all tasks above.

- [ ] **Step 1:** Start the child dev server (`cd frontend/apps/child && pnpm dev --host 100.72.41.99 --port 5174`) and open `http://100.72.41.99:5174/child/learning?view=atlas` with a logged-in demo child (use the existing `numina-sim-test` skill for login flow if needed).
- [ ] **Step 2:** Verify visually and by interaction: only one view (no tabs); drag pans the subject islands; wheel zooms on desktop; tapping a subject descends to domains, domains→topics, topics→stages; stage pager appears only for topics with >3 difficulties; search finds a topic by Chinese and English keyword and jumps to it; Escape/back returns one level.
- [ ] **Step 3:** Verify deep links by direct navigation: `?view=ocean`, `?view=list`, `?view=graph`, `?new=<topicId>`, and a full `?view=atlas&subject=mathematics&domain=Fractions&topic=<id>&stage=1` round-trip; all render the atlas at the right level.
- [ ] **Step 4:** Run `pnpm test:run`, `pnpm typecheck`, and `pnpm build` in `frontend/apps/child`; expect all PASS.
- [ ] **Step 5:** No commit unless a fix is needed; if one is needed, commit the fix with a message naming the verified defect.
