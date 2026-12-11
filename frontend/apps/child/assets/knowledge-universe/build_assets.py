"""Generate the knowledge-universe art kit (illustrated miniature dioramas).

Run from the repository root:
    python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
        --script frontend/apps/child/assets/knowledge-universe/build_assets.py \
        --mode none --timeout 600

This script is the single source of truth: it writes four GLBs plus
``model.blend``. Geometry, materials and detail recipes live in
``artkit.py`` (primitives + surface textures) and ``dioramas.py``
(the 16 dioramas). Object naming keeps the runtime contract:

* ``Subject_<subject>_*``  -- one floating island world per school subject
* ``Domain_<Domain>_*``    -- one island per mathematics domain
* ``CloseUp_<Landmark>_*`` -- the cottage / dome / gate / monument
* ``PlanetDecor_*``        -- small props instanced on the planet shell
* ``IslandLandmarks_*``    -- the shared close-up island body
* ``StageStations_*``      -- the three stage markers on the island path

Every diorama shares one close-up island (``IslandLandmarks_Surface``) in panel
C, so subject and domain islands carry their own carved rock body
(``<Prefix>_Island``).
"""
import json
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
SKILL_SCRIPTS = '/Users/vincentruan/.claude/skills/blender-modeler/scripts'
if SKILL_SCRIPTS not in sys.path:
    sys.path.insert(0, SKILL_SCRIPTS)

import modelkit as mk  # noqa: E402
import artkit  # noqa: E402
import dioramas  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '../../../../..'))
ASSET_DIR = HERE
OUT = os.path.join(ROOT, 'frontend/apps/child/public/models/knowledge-universe')
os.makedirs(OUT, exist_ok=True)

GLB_FILES = ['planet-decor.glb', 'island-landmarks.glb', 'stage-stations.glb', 'landmark-kit.glb']

# Subjects, in the same order and with the same keys the runtime uses.
SUBJECTS = [
    ('chinese', 0.4),
    ('mathematics', 1.1),
    ('english', 2.0),
    ('ethics_law', 1.4),
    ('art', 0.9),
    ('pe_health', 1.7),
    ('personal_social', 2.3),
    ('information_technology', 2.7),
]
DOMAINS = [
    ('Fractions', 'fractions', 0.2),
    ('Decimal', 'decimal', 0.7),
    ('Percentage', 'percentage', 1.3),
    ('Ratio', 'ratio', 1.9),
    ('Geometry', 'geometry', 2.5),
    ('Measurement', 'measurement', 3.1),
    ('Number', 'number', 3.7),
]
# Close-up landmarks, matching the runtime stage positions in
# UniverseSceneBuilder.ts stageCoords (cottage back-left, dome front-centre,
# gate front-right, monument back-right); coordinates are in runtime units.
CLOSEUP_ORIGIN = (0.0, 0.0)
CLOSEUPS = [
    ('Cottage', dioramas.build_closeup_cottage, (0.0, 0.0)),
    ('Dome', dioramas.build_closeup_dome, (0.0, 0.0)),
    ('Gate', dioramas.build_closeup_gate, (0.0, 0.0)),
    ('FractionMonument', dioramas.build_closeup_monument, (0.0, 0.0)),
]

# Landmark-kit anchors in the runtime (world units); export is 1:1 so the
# authored close-up layout above maps straight onto these.
_PAL = None


def pal():
    global _PAL
    if _PAL is None:
        _PAL = dioramas.Pal()
    return _PAL


def _island_body(kit, prefix, seed):
    """Grass plateau + carved rock skirt under a diorama (one two-material mesh)."""
    dioramas.set_island_seed(seed)
    mesh = artkit.heightfield_island_mesh(f'{prefix}_Island', segments=80, seed=seed)
    kit.mesh_obj(f'{prefix}_Island', mesh, (0, 0, 0), [pal()['grass'], pal()['rock']], smooth=True)


def build_subject_worlds():
    kit = artkit.Kit('LandmarkKit')
    p = pal()
    for subject, seed in SUBJECTS:
        prefix = f'Subject_{subject}'
        _island_body(kit, prefix, seed)
        dioramas.SUBJECT_BUILDERS[subject](kit, p, seed=seed)
    return kit


def build_domain_islands():
    kit = artkit.Kit('DomainIslands')
    p = pal()
    for _name, slug, seed in DOMAINS:
        prefix = f'Domain_{_name}'
        _island_body(kit, prefix, seed)
        dioramas.BUILDERS['domain'][slug](kit, p, seed=seed)
    return kit


def build_closeups(landmark_kit):
    """C: three stage landmarks (+ a theme monument), authored at their own origin.

    The runtime places each landmark group at its stage coordinate and scales
    it by ~1.2, so every landmark is built around (0, 0) standing on y = 0.
    The shared island body is exported separately as `island-landmarks.glb`.
    """
    for name, builder, origin in CLOSEUPS:
        dioramas.set_island_seed(0.0)
        if name == 'FractionMonument':
            builder(landmark_kit, pal(), origin=origin, seed=4.0, label='1/2')
        else:
            builder(landmark_kit, pal(), origin=origin, seed=4.0)


def build_planet_decor():
    """Small props instanced across the planet shell in panel A."""
    kit = artkit.Kit('PlanetDecor')
    p = pal()
    rng = __import__('random').Random(11)
    for k in range(16):
        a = math.tau * k / 16 + rng.uniform(-0.1, 0.1)
        tilt = rng.uniform(-0.9, 0.9)
        r = 1.0
        x = math.cos(a) * math.cos(tilt) * r
        y = math.sin(a) * math.cos(tilt) * r
        z = math.sin(tilt) * r
        kind = k % 4
        if kind == 0:
            kit.cyl(f'PlanetDecor_Tree_{k}', 0.006, 0.02, (x, y, z), p.f('bark', 0.8), seg=5)
            kit.sphere(f'PlanetDecor_TreeTop_{k}', 0.016, (x, y, z + 0.014), p.f('pine', 0.8), seg=6,
                       scale=(1, 1, 1.5))
        elif kind == 1:
            kit.blob(f'PlanetDecor_Mesa_{k}', (x, y, z), (0.055, 0.04, 0.03), p.f('rock', 0.85),
                     seed=k, subdiv=1)
        elif kind == 2:
            kit.blob(f'PlanetDecor_Shrub_{k}', (x, y, z), (0.025, 0.025, 0.018), p.f('leaf', 0.8),
                     seed=k + 40, subdiv=1)
        else:
            kit.blob(f'PlanetDecor_Cloud_{k}', (x, y, z), (0.07, 0.045, 0.028), p.f('white', 0.9),
                     seed=k + 80, subdiv=2)
    kit.export('planet-decor.glb', OUT)
    return kit


def build_hero_globe_asset(kit):
    dioramas.build_hero_globe(kit, pal())


def build_island_landmarks():
    """The shared close-up island body (runtime scales it by 2.4)."""
    kit = artkit.Kit('IslandLandmarks')
    p = pal()
    dioramas.build_sky_island(kit, p, seed=0.0)
    # Rim foliage so the island edge is not a bare green line.
    island = kit.export_objects[0].data
    dioramas.rim_foliage(kit, p, 'IslandLandmarks', seed=0.0)
    return kit


def build_stage_stations():
    """Three stage markers sitting on the shared island path."""
    kit = artkit.Kit('StageStations')
    p = pal()
    stations = [(-0.42, -0.10, 'Basic', 'mint'), (0.02, -0.20, 'Advanced', 'lake'),
                (0.44, 0.10, 'Challenge', 'lavender')]
    for x, y, name, color in stations:
        z = artkit.island_top(x, y, 0.0)
        kit.cyl(f'StageStations_{name}Plinth', 0.06, 0.03, (x, y, z + 0.012), p['stone'], seg=12)
        kit.cyl(f'StageStations_{name}Post', 0.012, 0.16, (x, y, z + 0.10), p.f(color, 0.5), seg=8)
        kit.sphere(f'StageStations_{name}Orb', 0.028, (x, y, z + 0.20), p.f(color, 0.35), seg=14)
        kit.cyl(f'StageStations_{name}Halo', 0.042, 0.006, (x, y, z + 0.20), p['glass'], seg=16,
                rot=(math.pi / 2, 0, 0))
    kit.export('stage-stations.glb', OUT)
    return kit


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mk.reset_scene()

    planet = build_planet_decor()
    island = build_island_landmarks()
    island.export('island-landmarks.glb', OUT)
    stages = build_stage_stations()

    landmark = build_subject_worlds()
    build_domain_islands()
    build_closeups(landmark)
    build_hero_globe_asset(landmark)
    for subject, color in [('chinese', 'coral'), ('mathematics', 'lake'), ('english', 'gold'),
                           ('ethics_law', 'lavender'), ('art', 'blossom'), ('pe_health', 'mint'),
                           ('personal_social', 'amber'), ('information_technology', 'aqua')]:
        dioramas.build_subject_symbol(landmark, pal(), subject, color)
    landmark.export('landmark-kit.glb', OUT)

    path = os.path.join(ASSET_DIR, 'model.blend')
    bpy.ops.wm.save_as_mainfile(filepath=path)
    print(f'BLEND: {path}')

    materials = sorted({mat.name for mat in bpy.data.materials if mat.name.startswith('ku_')
                        and mat.users > 0} | {mat.name for mat in bpy.data.materials if mat.name.startswith('Sk_')})
    manifest = {
        'assets': GLB_FILES,
        'materials': materials,
        'collections': ['PlanetDecor', 'IslandLandmarks', 'StageStations', 'LandmarkKit',
                        'DomainIslands'],
        'objects': {
            'planets': len(planet.export_objects),
            'islands': len(island.export_objects),
            'stages': len(stages.export_objects),
            'landmarks': len(landmark.export_objects),
        },
        'generator': 'frontend/apps/child/assets/knowledge-universe/build_assets.py',
    }
    with open(os.path.join(ASSET_DIR, 'manifest.json'), 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
    print('MANIFEST:', manifest)


if __name__ == '__main__':
    main()
