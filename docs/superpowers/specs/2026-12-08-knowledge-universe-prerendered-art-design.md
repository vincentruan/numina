# Knowledge Universe — Prerendered 2.5D Art Route

Date: 2026-12-08

## Intent

The current real-time low-poly dioramas clear functional and layout gates but stay ~14–18 points below the illustrated reference at the 90-point visual threshold. The user chose the prerendered-art route: move the illustrated detail into offline-rendered transparent sprites while keeping the scene explorable in real time.

## Goals

- Raise A/B/C visual fidelity towards the reference's painted miniature density.
- Keep all existing interactions: level transitions, tapping worlds/islands/stages, camera flight, parallax, labels, progress and the original `/child/learning/castle-3d` URL.
- Keep deterministic A/B/C screenshots for 390×844, 430×932 and tablet.
- Keep Snowflake IDs as strings; do not fabricate mastery/XP or touch question/course/scoring code.

## Non-goals

- No copying the reference's proprietary characters or assets.
- No reduction of the 90-point acceptance threshold.
- No claiming PASS until the strict visual verdict clears 90.

## Constraints

- Blender 5.2.3 is available headless via `bmod.py`.
- Existing GLB kits and `build_assets.py` are the geometry source of truth.
- The child app uses Three.js; WebGPU is attempted first with a verified WebGL2 fallback.
- Incremental formatting only; do not reformat untouched modules.

## Approaches considered

1. **Keep tuning real-time low-poly art** — rejected. Seven measured attempts failed; the remaining gap is image density and lighting, not camera parameters.
2. **Prerendered illustrated sprites (chosen)** — render each world/island/landmark group offline from a fixed camera with transparent background, then display as camera-facing planes. Real-time code keeps navigation, parallax, particles, path glow and labels.
3. **Lower the acceptance bar to “toy style”** — rejected by the user's route choice.

## Design

### Offline asset pipeline

- Add a dedicated Blender render script alongside `build_assets.py` that opens the existing `model.blend`, frames named collections/objects from a consistent three-quarter camera, and renders RGBA PNGs with soft studio lighting and an AgX/AgX-like filmic look.
- Produce one sprite per visual subject:
  - A: eight subject worlds (`Subject_*` in `LandmarkKit`), plus the hero globe if needed.
  - B: all seven `Domain_*` kits defined in `build_assets.py` — Fractions, Decimal, Percentage, Ratio, Geometry, Measurement and Number — so any generated family has a sprite; the deterministic fixture shows five of them.
  - C: three close-up landmarks: `CloseUp_Cottage`, `CloseUp_Dome`, `CloseUp_Gate`, plus `CloseUp_FractionMonument` for non-fraction domains and a procedurally matched island base.
- Write `frontend/apps/child/public/models/knowledge-universe/sprites/manifest.json` with sprite name, image path, intrinsic pixel size and world-space width/height. Keep sprite names as stable string IDs.
- Keep source `.blend` and the render script under `frontend/apps/child/assets/knowledge-universe/`.
- Add a checker that verifies every manifest entry exists, is RGBA, and has non-trivial alpha coverage.

### Runtime integration

- Extend `UniverseAssets` to load sprite textures in parallel with GLBs. Sprite loading failure is non-fatal and falls back to existing low-poly art.
- Add a small sprite layer helper that creates a `PlaneGeometry` with `MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })` and positions it at the **visual art group's transform**, not at the invisible pick collider: A's collider sits at `y=0.2` while the diorama is placed at `y=-0.95` and scaled 2.35–2.85. Match the visual group's transform so the sprite lands where the art already is. `toneMapped: false` is deliberate: the PNGs are already AgX-baked, and the renderer's ACES pass would otherwise wash them out a second time. The quads face the camera from `onBeforeRender`, since orbit changes camera theta.
- Hide only the visual low-poly children of a world when its sprite is available; keep the invisible pick collider and all `userData` used by labels/raycasting. Exclude sprite planes from `framingTargets` so camera fit remains deterministic and based on the true interactive world geometry.
- Keep the real-time starfield, cloud bands, navigation arrows, path glow, waterfall sparkles and camera flight. Sprites are billboards that face the camera; subtle depth offsets preserve parallax.
- Preserve all existing test selectors and `data-test` attributes.

### Verification

- Regenerate the nine A/B/C screenshots with the existing visual spec.
- Run the strict visual-verdict comparison against `reference.png`. There is no automated fidelity scorer; the assistant runs `/oh-my-claudecode:visual-verdict`, records its JSON in `verification/comparison.md`, and only calls the visual gate PASS when that verdict is `score >= 90`.
- Re-run child unit tests, lint, typecheck, build, visual E2E and performance probes.
- Keep unchanged functional gates green; if a sprite fails to load, confirm the fallback still renders a clickable world.

## Open implementation choices

- Exact sprite resolution and camera angle will be chosen from the first render sheet.
- Whether the hero globe stays as real-time geometry or becomes a sprite will be decided after the first A screenshot.
- No API, backend, question bank or scoring changes are expected.
