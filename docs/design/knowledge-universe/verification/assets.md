# Blender asset manifest — My Knowledge Universe

Status: generated, measured, and verified on 2026-12-08. Geometry check: `KIT_GEOMETRY {"assemblies": 16, "errors": 0}`. Material check: `MATERIAL_CHECK PASS` (34/34 materials carry a base colour).

| Asset | Size | Triangles | Materials | Nodes |
|---|---:|---:|---:|---:|
| island-landmarks.glb | 138,076 B | 6,268 | 10 | 27 |
| landmark-kit.glb | 254,304 B | 10,980 | 11 | 62 |
| planet-decor.glb | 180,808 B | 7,368 | 10 | 50 |
| stage-stations.glb | 72,076 B | 3,140 | 7 | 15 |
| **Total** | **645,264 B** | **27,756** | — | **154** |

Triangle counts and node counts are read directly from the glTF accessors and node arrays; file sizes are `stat` sizes. `landmark-kit.glb` is the fourth kit added on 2026-12-08 and is required at runtime by `UniverseSceneBuilder.ts` (`assets.glbs.get('landmark-kit')`).

Source of truth: `frontend/apps/child/assets/knowledge-universe/build_assets.py`
Blender scene: `frontend/apps/child/assets/knowledge-universe/model.blend`
Spec: `frontend/apps/child/assets/knowledge-universe/spec.json`
Review renders: `frontend/apps/child/assets/knowledge-universe/renders/iter_16/shaded_sheet.png`
Final render: `frontend/apps/child/assets/knowledge-universe/renders/final-v4.png`

Shared materials (from `manifest.json`): `ku_cocoa_74_0`, `ku_coral_68_0`, `ku_coral_74_0`, `ku_cream_68_0`, `ku_cream_74_0`, `ku_gold_74_0`, `ku_lake_68_0`, `ku_lake_74_0`, `ku_lavender_68_0`, `ku_lavender_74_0`, `ku_leaf_74_0`, `ku_mint_68_0`, `ku_mint_74_0`, `ku_paper_74_0`, `ku_stone_74_0`, `ku_stone_light_74_0`.

Generation command:

```bash
python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/build_assets.py \
  --mode none --timeout 300
```

Verification commands:

```bash
python3 frontend/apps/child/assets/knowledge-universe/check_materials.py
python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/check_kit.py \
  --blend frontend/apps/child/assets/knowledge-universe/model.blend
```

## Known material-export constraint

glTF export does not carry procedural noise / HSV shader nodes. A material whose Base Color is driven by a node graph exports with neither `baseColorTexture` nor `baseColorFactor`, and renders pure white in the browser. `build_assets.py` therefore bakes the palette colour into the Principled BSDF Base Color socket (disconnecting the original link) before export. `check_materials.py` fails the build if any material regresses to uncoloured.

Rollback snapshot of the pre-2026-12-08-assets state: `verification/rollback/glb-20261208-111118/` and `verification/rollback/blend-20261208-111118/`.

## Prerendered sprite pipeline (route A, chosen 2026-12-08)

The real-time scene still uses the GLB kits above as the source geometry. The
illustrated overlay route renders selected Blender object groups from `model.blend`
into transparent RGBA sprites and keeps only the real-time starfield, navigation,
labels and camera flight. Design: `docs/superpowers/specs/2026-12-08-knowledge-universe-prerendered-art-design.md`.

Status: **generated and runtime-integrated on 2026-12-08; visual fidelity still below the 90-point acceptance line.**

- Renderer script: `frontend/apps/child/assets/knowledge-universe/build_sprites.py`
- Rendered PNGs: 28 transparent 512×512 RGBA files under `frontend/apps/child/public/models/knowledge-universe/sprites/`
- Render manifest: `frontend/apps/child/public/models/knowledge-universe/sprites/manifest.json`
- Runtime manifest: `frontend/apps/child/src/components/learning/knowledgeUniverse/spriteManifest.ts`
- Coverage: alpha sampled from all 19 PNGs; every file has transparent background and non-trivial opaque coverage (17.91%–57.13% fully opaque pixels). Automated checker: `python3 frontend/apps/child/assets/knowledge-universe/check_sprites.py` → `PNG_CHECK PASS entries=28`.
- Runtime: `UniverseSprites.ts` loads all sprites with `SRGBColorSpace`; failures are non-fatal and fall back to the GLB/low-poly art. `UniverseSceneBuilder.ts` uses `spriteArt` planes only where the corresponding sprite exists, keeps pick colliders and `userData`, and excludes sprite planes from camera framing.
- Strict visual verdict after integration: A 88 / B 78 / C 84 (`revise`), below threshold; no visual PASS claimed.
