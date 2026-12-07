# Blender asset manifest — My Knowledge Universe

Status: generated and measured. Geometry check: `GEOMETRY CHECK: 0 errors, 0 warnings`.

| Asset | Size | Triangles | Materials | Meshes |
|---|---:|---:|---:|---:|
| island-landmarks.glb | 70,428 B | 3,196 | 8 | 11 |
| planet-decor.glb | 151,640 B | 6,292 | 10 | 42 |
| stage-stations.glb | 31,708 B | 1,208 | 6 | 8 |

Source: `frontend/apps/child/assets/knowledge-universe/build_assets.py`
Blender scene: `frontend/apps/child/assets/knowledge-universe/model.blend`
Spec: `frontend/apps/child/assets/knowledge-universe/spec.json`
Review sheet: `frontend/apps/child/assets/knowledge-universe/renders/iter_03/shaded_sheet.png`
Final render: `frontend/apps/child/assets/knowledge-universe/renders/final.png`

Shared material names (from `manifest.json`): `ku_cocoa_74_0`, `ku_coral_68_0`, `ku_coral_74_0`, `ku_cream_68_0`, `ku_cream_74_0`, `ku_gold_74_0`, `ku_lake_68_0`, `ku_lake_74_0`, `ku_lavender_68_0`, `ku_lavender_74_0`, `ku_leaf_74_0`, `ku_mint_68_0`, `ku_mint_74_0`, `ku_paper_74_0`, `ku_stone_74_0`, `ku_stone_light_74_0`.

Generation command:

```bash
python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --model frontend/apps/child/assets/knowledge-universe/build_assets.py \
  --spec frontend/apps/child/assets/knowledge-universe/spec.json \
  --out frontend/apps/child/assets/knowledge-universe/renders/iter_03 \
  --mode both --final frontend/apps/child/assets/knowledge-universe/renders/final.png
```

The three GLBs are separate art kits for lazy loading: planet decor, floating-island landmarks, and one-island stage stations. Triangle counts are read directly from glTF primitive accessors.
