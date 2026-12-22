# Learning Universe Consolidation — Design

**Date:** 2026-12-21
**Status:** Draft (awaiting approval)
**Area:** `frontend/apps/child` — knowledge map (`/child/learning`)

---

## Intent and Why

The knowledge map page (`/child/learning`) currently has **four entry tabs** — 宇宙 (atlas, default), 海洋 (ocean), 列表 (list), 图形 (graph). These are a development leftover: four different renderings of the same underlying taxonomy (subject → domain → topic + learning progress). The product goal is to **consolidate to a single entry** so a child lands on the knowledge map, can see all subjects, and click into one to learn.

We keep the **universe (atlas)** — the newest, most polished visual — and remove the ocean/list/graph views. But the universe, as it stands, is **not** what the user believes it to be, and it is missing a navigation level:

1. **The universe is not a pan/zoom canvas.** It is a **paginated grid** of islands (prev/next buttons, static layout, no camera). The user expects "zoom/drag to see all subjects" — that interaction does not exist yet.
2. **The universe skips the `domain` level.** The ocean is `subject → domain → topic`; the universe is `subject → topic → stage`. Clicking a subject jumps straight into a flat list of that subject's topics (up to ~547 for Science), with no domain grouping in between. This is the "漏了一级" the user spotted.
3. **No view currently has search.** The user recalled search in the list view; it does not exist there today. Search is new work in any case.

The taxonomy is large: **8 subjects / 1,590 topics** in os-taxonomy; the Beijing taxonomy can surface up to ~17 subjects. At level A on a phone, the paginated grid splits the 8–17 subject islands across multiple pages — the exact "three pages" symptom.

## Goals

- One entry into the knowledge map: the universe. Remove ocean/list/graph tabs and their self-contained component subtree.
- The universe becomes a **layered pan/zoom canvas**: drag to pan, pinch / wheel to zoom, tap a node to zoom into the next level with a smooth transition.
- Add the missing **domain** level, so navigation is `subject → domain → topic → stage`. This covers the ocean's data model exactly and fixes the "missing level."
- Keep a **search** capability: type a keyword and jump straight to the matching topic's level.
- Preserve the universe's visual identity: starfield background, island artwork, chips, progress bars, level transitions.
- Keep the accessible fallback (list mode for tiny viewports), `aria-live` announcements, and Escape-to-go-back keyboard behavior.
- Preserve exploration telemetry (`useMapExploration` — zoom/interaction recording) so the existing R11/R12 measurement still works.

## Non-Goals / Anti-Goals

- **Not** building a single continuous infinite map where all 1,590 topics live in one shared 2D space (that was path B; rejected — higher risk/effort for no product gain here).
- **Not** removing the "today's recommendation" feature — it lives on the home page (`ChildHomePage`) and `LearningProgressPage`, so dropping the map's own recommendation card is safe.
- **Not** introducing a backend search endpoint — 1,590 rows is well within client-side filtering range.
- **Not** touching server code, the taxonomy data, or the practice-session flow.
- **Not** redesigning the atlas artwork or color system.

## Constraints

- `view=atlas` must remain the default and the deep-link target (home page already pushes `/learning?view=atlas`). Removing the other views must not break that.
- Legacy deep links `?view=ocean|list|graph` and `?new=<topicId>` should still resolve (to the atlas) rather than 404 or blank.
  **Correction:** `atlasRedirectQuery` in `router/index.ts` is only invoked by the `learning/castle-3d` redirect — it never runs for a direct `/learning?view=ocean` visit. Absorption therefore has to live in `LearningMapPage.vue` (treat any non-`atlas` view value as atlas) and/or in a `/learning` route redirect. The page already has `isAtlasView`/`mapViewFromQuery`; after removal it simply treats every value as atlas.
- Node count per level is bounded, so **no virtualization** is needed — all nodes at a level render directly. Real bounds from `os-taxonomy`: 8 subjects; up to 19 domains per subject (Science); up to 75 topics per domain (English "Grammar & Punctuation"). 75 DOM nodes on one canvas is fine; the compact list scrolls (`nka-list` already has `overflow:auto`).
- **Stage level keeps its existing 3-per-page pagination.** A topic can legitimately have 4–5 difficulties (`stageDifficulties` allows 1–5), and `stageAnchors()` only authors positions for 1–3 — `stageMarkup()` indexes `a[i]` unconditionally, so rendering 4–5 stages unpaginated throws. The stage level is the deepest "enter practice" detail scene, not a browsing surface, so pagination stays there. Browsing levels (subject/domain/topic) have no pagination.
- The universe runtime (`runtime.mjs`) is a hand-rolled DOM renderer with no framework; the new interaction should be added there (not a rewrite into a library) to keep the change incremental and the artwork pipeline intact.
- Accessibility: keep the existing `nka-list` fallback for compact screens, `role="region"`, `aria-live`, focus restore, and keyboard Escape-back. New pan/zoom must not trap focus or swallow keyboard scrolling on non-gesture devices.

## Approaches

### A. Layered pan/zoom canvases — **CHOSEN**

Each level is its own pan/zoom canvas (drag to pan, pinch/wheel to zoom). Tapping a node animates into the next level; a back control (and pinch-out / Escape) returns to the previous.

```
subject (8)  →  domain (per subject)  →  topic (per domain)  →  stage (1–5, → practice)
```

- Reuses the universe's existing island artwork and DOM node rendering; adds a transform container + gesture handling.
- Solves "missing level" and "see all subjects" with bounded node counts.
- **Trade-off:** needs new gesture code and a level-transition animation; per-level layout is authored (constellation) rather than auto-laid-out.

### B. One continuous infinite map — rejected

All 1,590 topics in one shared pannable/zoomable space. Closest to the literal "drag to see everything," but requires spatial layout of 1,590 nodes, viewport virtualization, hit-testing, and a fully rewritten interaction layer — materially higher risk/effort for no additional product value at this consolidation.

## How It Will Be Built (decided)

### Level structure & routing

- Navigation becomes `subject → domain → topic → stage`, driven by query params on `/learning`:
  `view=atlas&subject=<subject>&domain=<domain>&topic=<id>&stage=<n>`
- `domain` carries the **raw Title-Case taxonomy string** (e.g. `Grammar & Punctuation`); Vue Router URL-encodes spaces/`&`/apostrophes when the query is passed as an object, so no slug mapping is needed and no data is lost. Topics with an empty domain use the existing `__other__` sentinel already used by `KnowledgeOcean` (`row.domain || '__other__'`), so the query round-trips.
- `useKnowledgeAtlas` (`features/knowledge-atlas/useKnowledgeAtlas.ts`) gains a **D (stage) → C (topic) → B (domain) → A (subject)** descent/ascend model, replacing the current A/B/C mapping.
- New adapter builders in `adapter.ts`:
  - `buildDomainSnapshot(subject, title, rows, t)` — groups `TopicIndexRow` by `domain` for the new B level.
  - Existing `buildTopicSnapshot` becomes the C level (topics within a domain, with dependency edges).
  - Existing `buildStageSnapshot` becomes the D level (unchanged).
  - `buildSubjectSnapshot` stays the A level.

### Pan/zoom interaction (in `runtime.mjs`)

- Add a **camera** (`{x, y, scale}`) and a **transform container** wrapping `.nka-content`'s node layer. Pan via pointer-drag; zoom via wheel (desktop) and pinch (touch, borrowed from `KnowledgeOcean.vue`'s `PinchState` pattern); double-tap to descend into the node under the finger.
- Level transitions animate by scaling/translating the camera toward the tapped node's world position, then swapping the node set.
- Node positions come from a **world-coordinate layout** (the existing `atlasLayout` becomes a world-layout generator); screen position = `world * scale + pan`.
- Keep the mouse tilt/hover effect (`onPointer`) and the `prefers-reduced-motion` guard.

### Search

- Client-side over the loaded topic index (1,590 rows). A search field (Vant `van-search`, styled to the universe theme) filters by `name` / `name_zh` / `subject` / `domain`.
- Selecting a result deep-links to `subject&domain&topic` and zooms to that topic.
- No new endpoint; reuses the already-fetched index. Debounced, with a compact result list and an "empty" state.

### Removing the three views

- Delete the tabs; the atlas becomes the only body of `LearningMapPage.vue`.
- Remove the self-contained subtree: `KnowledgeOcean.vue`, `ClusterMap.vue`, `GraphMap.vue`, `SubjectTabs.vue` and their exclusive children (`ContinentFog.vue`, `DomainSection.vue`, `ClusterTerritory.vue`, `PathOverlay.vue`, `PrerequisiteGuidance.vue`, `TopicConstellation.vue`, `TopicGrid.vue`, and `TopicNode.vue` — imported only by `ClusterTerritory.vue`), plus now-orphaned helpers if unused elsewhere (`useClusterTerritories`, `masteryStatus`, the map-only parts of `continentThemes`).
- Remove the orphaned spec files too: `ClusterMap.test.ts`, `SubjectTabs.test.ts`, `ClusterTerritory.test.ts`, `ContinentFog.test.ts`, `DomainSection.test.ts`, `TopicGrid.test.ts`, `PrerequisiteGuidance.test.ts`, `TopicNode.test.ts`.
- **Keep** shared helpers used by other pages: `useRecommendationPath` (also `LearningProgressPage`), `domainLabel`, and any `continentThemes` exports still referenced.
- **Add** zoom/interaction events to the new runtime and `KnowledgeAtlas.vue` (today the atlas emits none; `useMapExploration` is wired only to `KnowledgeOcean`'s `@zoomed`/`@interacted`), then re-hook `recordZoom`/`recordInteraction`/`recordTopicSelection`/`flush`/`start` to the atlas's descent. Keep the `max_zoom_level` contract at **0|1|2** (subject=0, domain=1, topic=2) so the backend meaning is unchanged; reaching the stage level reports 2.
- `mapViewFromQuery` / `onShellViewChange` / the ocean/list/graph state (`oceanSubject`, `oceanDomain`, `viewMode`, `selectedSubject`, `mapItems`, etc.) are removed or replaced by the atlas-only state.

### Defaults left to the builder

- Domain-level artwork: reuse the parent subject's island art for domain nodes (no new art generation) — flag if a distinct domain visual is wanted.
- Exact pan/zoom clamp bounds (min/max scale) and transition timing — pick values that feel consistent with the existing `nka-float`/tilt animation speeds.
- Where the search field sits (e.g., pinned under the header vs. an icon-revealed overlay) — default to a pinned field, matching the atlas's existing header.
- Whether to keep the "back" arrow + pinch-out + Escape as the three ways up (yes, all three).

## Verification

- `frontend/apps/child` unit tests pass; `LearningMapPage.test.ts` and `knowledgeAtlas.test.ts` updated to the new 4-level contract.
- Manual: `/child/learning` shows only the universe; pan/zoom/descent works on desktop (wheel) and mobile (pinch); search jumps to a topic; deep links `?view=ocean|list|graph` still render the atlas; `?new=` still resolves; `view=atlas&subject=&domain=&topic=` round-trips.
- No orphaned imports (build passes, no dead-code references to removed components).
