# Numina 3D Asset Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrate the supplied GLB/PBR/texture assets into the existing child knowledge universe A/B/C scenes without changing business logic, picking, or the single render loop.

**Architecture:** Extend `NuminaAssetRuntime.ts` into a cache/instance/animation layer with correct base-path URLs and disposal. Pass an optional visual bundle into the existing `buildUniverseScene`, add GLB instances as non-pickable decoration under existing nodes, and drive `NuminaAssetAnimator.update(delta)` from `UniverseScene.vue`'s existing `onFrame` hook.

**Tech Stack:** Vue 3 + TypeScript, Three.js r187, `GLTFLoader`, Vitest + happy-dom, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-13-numina-3d-asset-integration.md`

## Global Constraints

- Do not upgrade dependencies.
- Do not create a second WebGPU renderer, render loop, camera, raycaster or picking system.
- Do not change learning APIs, Pinia stores, routes, mastery, level lock/unlock, knowledge graph or practice navigation.
- All public URLs must respect `import.meta.env.BASE_URL`; Vite base is `/child/`.
- Every GLB failure must fall back to existing procedural/sprite art without a blank scene.
- `prefers-reduced-motion` must stop nonessential animation while preserving state feedback.
- Dispose instance-owned resources and clear animator callbacks on unmount/rebuild.
- Use Chinese in user-facing prose; report only commands actually run.

## Review Focus

- Base path: `/assets/...` 404s under `/child/`; runtime must resolve `BASE_URL`.
- Resource ownership: disposing a cloned instance must not dispose cached template geometry/material/texture.
- Picking: GLB decoration must not enter `pickTargets` or change locked-node clickability.
- Reduced motion: `update(delta)` must leave transforms unchanged and `dispose()` must prevent future updates.
- Renderer fallback: WebGPU init failure must still yield WebGL2 backend, not an unusable scene.
- Mobile: shadows/cross-pointer DPR must not regress; GLB count and motion amplitude stay bounded.

---

### Task 1: Harden Numina asset runtime

**Files:**
- Modify: `frontend/apps/child/src/components/learning/knowledgeUniverse/NuminaAssetRuntime.ts`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/NuminaAssetRuntime.test.ts`

**Interfaces:**
- Consumes: `three@0.187.0`, `GLTFLoader` from `three/addons/loaders/GLTFLoader.js`.
- Produces:
  - `numinaAssetUrl(path: string): string`
  - `NuminaAssetLibrary.load(url: string, options?: NuminaAssetOptions): Promise<THREE.Group>`
  - `NuminaAssetAnimator.register(root, motion, phase?)`, `.update(deltaSeconds)`, `.dispose()`
  - `NuminaAssetSet` with `groups: ReadonlyMap<string, THREE.Group>`, `animator: NuminaAssetAnimator`, `dispose(): void`

- [ ] **Step 1: Write failing runtime tests**

Create `NuminaAssetRuntime.test.ts` with cases:
1. `numinaAssetUrl('models/floating-island.glb')` equals `${import.meta.env.BASE_URL.replace(/\/$/, '')}/assets/3d/numina/models/floating-island.glb` after normalizing trailing slash.
2. With `matchMedia` reporting reduced motion, `animator.register(group, 'float')` then `animator.update(0.016)` leaves `position.y`, `rotation.y`, `rotation.z` and `scale` unchanged.
3. `dispose()` removes registrations so a subsequent `update()` does not change transforms even when reduced motion is false.
4. Two `library.load()` calls for the same URL produce distinct `Group` identities and distinct material object identities while the parsed GLTF promise is cached (spy/loader stub acceptable).

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/NuminaAssetRuntime.test.ts`
Expected: FAIL because helpers/types do not exist yet.

- [ ] **Step 3: Implement the runtime**

In `NuminaAssetRuntime.ts`:
- Keep `NuminaMotion` and `NUMINA_3D_ASSETS`, but make each asset string a path relative to `assets/3d/numina/` and expose `numinaAssetUrl` for absolute resolution.
- Keep parsed-GLTF promise cache. On each `load()`, clone `gltf.scene`, clone materials per instance, apply options without mutating template, and return the `THREE.Group`.
- Add `NuminaAssetSet` with a `loadNuminaAssets(keys, options?)` helper that resolves failures individually and always returns a usable set.
- Track instance-owned cloned materials/textures; `NuminaAssetSet.dispose()` removes registered animation entries and disposes only tracked instance resources.
- Preserve standard glTF/vertex-color materials; do not apply PNG textures or PBR JSON wholesale. Set `SRGBColorSpace` only on textures explicitly attached by future opt-in code.

- [ ] **Step 4: Run the runtime test to verify it passes**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/NuminaAssetRuntime.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck runtime**

Run: `pnpm --dir frontend/apps/child typecheck`
Expected: PASS.

---

### Task 2: Add optional GLB decoration to A/B/C builder

**Files:**
- Modify: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseSceneBuilder.ts`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`

**Interfaces:**
- Consumes: `NuminaAssetSet` from Task 1.
- Produces:
  - `buildUniverseScene(level, model, focusId?, assets?, sprites?, numina?): UniverseScene`
  - `UniverseScene.numinaAnimator?: NuminaAssetAnimator`
  - Visual groups tagged `userData.type = 'numinaArt'` with `numinaAsset`, `numinaMotion`, `linkId`.

- [ ] **Step 1: Write failing builder tests**

Append to `UniverseSceneBuilder.test.ts`:
1. With a fake `numina` bundle containing mocked Groups for all nine assets, `buildUniverseScene('universe', ...)` adds `numinaArt` under subject groups and does not change `pickTargets` count relative to the same scene without the bundle.
2. Planet view: a Mathematics fractions family gets a `numinaArt` node with `numinaAsset === 'fractionPie'`; scene `pickTargets` still contains only nodes with original `type` metadata.
3. Island view: three stages get `book`/`fractionPie`/`portal` art in order and no `numinaArt` appears in `pickTargets`.
4. `disposeScene(scene)` clears `numinaArt` groups and invokes the bundle's `dispose()` through the scene disposal path without disposing shared external assets.

- [ ] **Step 2: Run the builder test to verify it fails**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`
Expected: FAIL on missing sixth argument/art nodes.

- [ ] **Step 3: Implement optional art helpers**

In `UniverseSceneBuilder.ts`:
- Import `NuminaAssetSet`, `NuminaAssetAnimator` types.
- Add a small `attachNuminaArt(parent, bundle, key, position, scale, motion, linkId)` helper that clones the supplied visual Group, tags it, registers motion with the bundle animator, and never pushes it to `pickTargets`.
- Add A mapping inside `buildPlanet`, B mapping inside `buildIsland`, C mapping in the island close-up stage loop. Keep positions near existing art/colliders and scales within their footprints.
- Expose `numinaAnimator` on the returned `UniverseScene` when a bundle is present; ensure `dispose()` calls bundle `dispose()` only if the scene owns it.

- [ ] **Step 4: Run the builder test to verify it passes**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`
Expected: PASS. Existing builder assertions still pass.

- [ ] **Step 5: Keep existing contract tests valid**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`
Expected: PASS.

---

### Task 3: Wire runtime into the single scene lifecycle

**Files:**
- Modify: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseScene.vue`
- Test: existing `UniverseScene.test.ts` plus one new source-contract assertion.

**Interfaces:**
- Consumes: `loadNuminaAssets`, `buildUniverseScene(..., numina?)`.
- Produces: scene loads optional art and animates it from the existing `onFrame` hook.

- [ ] **Step 1: Write failing contract test**

Append to `UniverseScene.test.ts`:
- Assert component source contains `loadNuminaAssets`, `numinaAnimator?.update`, and does not contain a new `requestAnimationFrame(` call.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement lazy load and frame hook**

In `UniverseScene.vue`:
- Add `numina: NuminaAssetSet | null`.
- In `mountScene()`, after existing asset loads, call `loadNuminaAssets()` with non-fatal error logging; if the generation changed, dispose immediately.
- Pass `numina ?? undefined` to `buildUniverseScene`.
- Track last frame timestamp; in the existing `lifecycle.mount(...)` `onFrame` callback, compute clamped delta and call `world?.numinaAnimator?.update(delta)`.
- In `dispose()`, dispose `numina` after `disposeScene(world)` and clear the reference. Rebuild via watcher follows the same path; never call `requestAnimationFrame`.
- Keep renderer initialization and WebGPU/WebGL2 fallback unchanged.

- [ ] **Step 4: Run the scene test to verify it passes**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`
Expected: PASS.

---

### Task 4: Full verification and integration report

**Files:**
- Create: `docs/NUMINA_3D_INTEGRATION_REPORT.md`

**Interfaces:**
- Consumes: results from Tasks 1–3.
- Produces: report with file list, GLB verification, A/B/C mapping, render-loop evidence, command results, unresolved issues.

- [ ] **Step 1: Run targeted tests**

Run: `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse`
Expected: PASS.

- [ ] **Step 2: Run lint, typecheck and build**

Run:
- `pnpm --dir frontend/apps/child lint`
- `pnpm --dir frontend/apps/child typecheck`
- `pnpm --dir frontend/apps/child build`

Record actual exit codes and output summaries.

- [ ] **Step 3: Browser acceptance**

Using the running dev server on port 5174, check:
- Network panel: nine GLB URLs return `200 model/gltf-binary`; PNG `image/png`; PBR JSON `application/json`.
- A/B/C navigation still emits correct IDs and stage actions; locked nodes remain non-actionable.
- `prefers-reduced-motion` emulation leaves GLB transforms stable.
- Renderer attribute shows `webgpu` or `webgl2`; no blank scene.
- Capture frame/memory metrics from `window.__universeMetrics` when available.

- [ ] **Step 4: Write report**

Create `docs/NUMINA_3D_INTEGRATION_REPORT.md` with:
- New/modified files.
- Table of every GLB: URL, HTTP status/MIME, mesh count, bbox from Node parse.
- A/B/C mapping table.
- Explicit statement that one existing render loop is reused.
- Exact commands and real results for typecheck/lint/tests/build.
- Browser evidence and unresolved issues (including anything not actually verified).

- [ ] **Step 5: Final review**

Run: `git diff --check` and inspect `git status --short`.
Expected: no whitespace errors; only intended files changed.
