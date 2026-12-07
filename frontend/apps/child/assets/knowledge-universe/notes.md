# Knowledge Universe art kit

## Brief

Reusable toy-sculpture art for the four-level knowledge universe. The reference image is a visual benchmark only; no proprietary characters or assets are copied. All parts sit on a common ground anchor and are exported as three GLBs for lazy loading in Three.js.

## Palette

Mint `#8FD6B4`, lake `#79B7D6`, cream `#F6E3B4`, coral `#E59A86`, lavender `#B9A6DB`, warm stone `#D9C9A3`, cocoa `#7B5A45`. Material values are linear RGB in the Blender generator.

## Assumptions

- Dimensions are in metres at miniature-diorama scale; lighting is warm key with cool fill.
- Planet decor and landmark props are separate export collections. Each is authored around the origin so Three.js can instance them on spheroids and islands.
- Stage stations share one island path: basic (low post), advanced (medium dome), challenge (arched gate). Difficulty comes from real question metadata; the models do not invent stage content.

## Iteration log

- `iter_01`: initial blockout. Result: 30 geometry errors, 1 warning. Sheet inspected: combined kit reads as a flat clutter of props around a large green island, not three separate dioramas; single global check applies cross-collection contact rules that do not match modular exports.
- `iter_02` fixes:
  1. Book: raise body depth to 0.09 m and page to 0.03 m (measured 0.07/0.025 vs spec).
  2. Tree: trunk radius to 0.043 m so beveled size is 0.08 m, crown radius to 0.17 m; seat trunk bottom onto pad top.
  3. Geometry: block size to 0.28 m so beveled size is 0.26 m; lower to pad top.
  4. Letter: plate size to 0.32/0.07/0.36 m; lower to pad top.
  5. Scale: post height to 0.375 m, beam to 0.48/0.055/0.055 m; pans joined to beam ends by short hangers.
  6. Palette/track/house/robot: match measured bevel sizes, lower onto pads; house roof changed from 4-sided radial cap to a true 0.42 x 0.38 x 0.16 m gable.
  7. Island: rock depth 0.46 m, grass 0.13 m; keep separate collections and check the whole kit only for part dimensions/contact within named groups.
  8. Stages: basic 0.22/0.22/0.30 m, advanced 0.24/0.24/0.38 m; challenge top named `StageChallenge` with two attached posts.
- `iter_03` result: 0 errors, 0 warnings. Shaded sheet inspected: props read as toy-scale book/tree/geometry/balance/palette/house/robot across the eight views; island silhouette is a layered rock cap; the three stage stations sit on one path. Remaining limitation: the review sheet renders all export collections at once, so Three.js must place them in separate level scenes; documented in `assets.md`.
