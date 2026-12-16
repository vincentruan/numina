# Numina 3D Asset Integration Design

**Date:** 2026-12-13
**Scope:** `frontend/apps/child` knowledge universe A/B/C scenes

## Intent

Safely integrate the supplied GLB models, PNG textures, PBR palette and animation runtime into the existing child knowledge universe. The models must become part of the live scenes, not a static demo, while leaving learning APIs, Pinia state, routing, mastery, locks, knowledge graph and practice navigation unchanged.

## Goals

- A 我的知识宇宙: subject worlds receive island/book/cottage/scale/fraction/planet/observatory art appropriate to their subject.
- B 数学星球: domain islands receive island/fraction/scale/planet art while keeping every existing ID, status, route and pick collider.
- C 分数浮岛: cottage, fraction pie and portal art augment basic/advanced/challenge stations; business state still controls availability.
- Reuse the existing scene, camera, raycaster, renderer and single render loop.
- Keep WebGPU → WebGL2 fallback, procedural fallback, reduced-motion behavior and mobile memory limits.
- Produce a real integration report with commands actually run.

## Non-goals

- No new renderer, render loop, camera or picking system.
- No changes to API, Pinia, router, mastery calculation, lock logic or knowledge graph.
- No dependency upgrades.
- No modification to source GLB/PNG files.
- No wholesale refactor of the existing scene builder.

## Approaches

1. **Replace procedural geometry with GLB roots as pick targets.** Rejected: changes pick mapping and framing, risks lock/mastery semantics and breaks existing tests.
2. **Independent overlay renderer and animation loop.** Rejected: violates the highest-priority constraint and doubles renderer/camera/loop resources.
3. **Optional visual layer inside the existing builder.** Chosen. The builder accepts an optional Numina art bundle and adds GLB instances as visual-only children near existing colliders; the scene component drives the shared animator from the existing `onFrame` hook. Without the bundle, all current procedural/sprite visuals remain unchanged.

## Design

### Runtime (`NuminaAssetRuntime.ts`)

- Resolve public URLs with `import.meta.env.BASE_URL` rather than `/assets/...`; Vite base is `/child/`.
- Keep `NUMINA_3D_ASSETS` as stable asset keys but expose absolute base-resolved URLs.
- `NuminaAssetLibrary.load()` continues to return a `THREE.Group` added to the existing scene. Cache parsed `GLTF` promises per URL; clone a fresh scene graph instance per load.
- Clone materials per instance so animation/disposal never mutates a cached template; do not blindly override embedded glTF/vertex-color materials.
- Track instance-owned geometry/materials/textures for disposal. Never dispose shared cached template geometry/material/textures from an instance.
- Support optional PBR palette/texture application only for explicitly named material roles, never indiscriminately. Current GLBs use vertex-colored `MeshStandardMaterial`, so the initial integration preserves embedded materials and treats PNG/PBR files as available optional data, not required overrides.
- `NuminaAssetAnimator` remains driven externally by the host. It must not create timers or loops. Add a clear reset/dispose that removes all registered entries and callbacks; reduced motion prevents transform changes.

### Builder (`UniverseSceneBuilder.ts`)

- Add optional final parameter `numina?: NuminaAssetSet` to `buildUniverseScene`; all existing callers remain valid.
- Add `animator?: NuminaAssetAnimator` to the returned `UniverseScene` only when the bundle is present.
- Add visual-only `numinaArt` groups under existing A planets, B islands and C stage/landmark groups. Never add these groups to `pickTargets`.
- Mapping:
  - A universe: `chinese` → book + cottage; `mathematics` → balance scale + fraction pie; `information_technology`/science-like subjects → observatory + ringed planet; other subjects → island + tree.
  - B planet: mathematics domain islands — fractions → fraction pie; decimals/percent/ratio/measurement → balance scale or ringed planet; geometry/other → floating island. Existing domain/stage IDs and routes are untouched.
  - C island: stage 1 → cottage; stage 2 → fraction pie; stage 3 → challenge portal. Trees decorate the island. Locked stages receive no additional interactive behavior; visual models do not change status or clickability.
- Motions: island `float`, planet `orbit`, portal `pulse`, tree `sway`; amplitude small enough to stay within the original collider footprint.

### Scene component (`UniverseScene.vue`)

- Load the Numina bundle lazily alongside existing assets; failures are logged and swallowed so procedural art remains.
- Rebuild the world with the optional bundle.
- Call `animator.update(deltaSeconds)` in the existing `onFrame` hook using a timestamp delta. No new `requestAnimationFrame`.
- Dispose the animator and world on rebuild/unmount; lifecycle already pauses on deactivation/visibility changes.
- Preserve current renderer initialization. Three.js r187 `WebGPURenderer` already falls back to a WebGL2 backend internally; report the backend from `renderer.backend`.

### Tests

- New `NuminaAssetRuntime.test.ts`: URL resolution, reduced-motion no-op, independent instances, dispose clears callbacks, load failure rejects without polluting cache.
- Extend `UniverseSceneBuilder.test.ts`: optional bundle adds `numinaArt` but does not change `pickTargets`, statuses, IDs or existing object counts; A/B/C mapping; dispose releases instance-owned resources.
- Existing contract tests must continue to pass unchanged.

## Risks and mitigations

- **Base path:** hard-coded public URLs fail under `/child/`. Use `import.meta.env.BASE_URL`.
- **Resource ownership:** GLTF cache templates must not be disposed per instance. Track only cloned instance resources.
- **Framing:** new art can enlarge `getBounds()`. Keep new art within existing silhouettes; verify A/B/C framing in browser.
- **Shadow cost:** mobile already caps DPR to 1 on coarse pointers and shadows are island-only. Disable shadows for new decorative GLB meshes on mobile/coarse pointer.
- **WebGL/WebGPU compatibility:** use standard glTF `MeshStandardMaterial` and vertex colors; textures set to `SRGBColorSpace` only when explicitly applied.
- **Browser acceptance:** model URL/MIME verified with dev server; scene interaction and reduced-motion must still be checked in browser before claiming full acceptance.

## Constraints

- Match user's language (Chinese) in user-facing prose.
- No dependency upgrades.
- Format only files touched.
- Report only commands actually executed and their real results.
