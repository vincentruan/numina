# Knowledge castle landmark models

Run `blender --background --python export_web_models.py` from the repository root.
The script writes GLBs to `frontend/apps/child/public/models/castle/` and keeps the same
local ground anchor (0,0,0) and +Y forward convention for all nine landmarks.

`model.blend` is the source scene from the reproducible Blender modelling pass;
`export_web_models.py` is the current source of truth for the exported web assets.
