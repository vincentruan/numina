"""Generate reusable Blender assets for the knowledge universe.

Run from the repository root:
    python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
        --model frontend/apps/child/assets/knowledge-universe/build_assets.py \
        --spec frontend/apps/child/assets/knowledge-universe/spec.json \
        --out frontend/apps/child/assets/knowledge-universe/renders/iter_01 \
        --mode both --final frontend/apps/child/assets/knowledge-universe/renders/final.png

The script is the single source of truth. It writes three GLBs plus model.blend
when run through blender directly; iteration edits are targeted, not rewrites.
"""
import json
import math
import os
import sys

import bpy

SKILL_SCRIPTS = '/Users/vincentruan/.claude/skills/blender-modeler/scripts'
if SKILL_SCRIPTS not in sys.path:
    sys.path.insert(0, SKILL_SCRIPTS)
import modelkit as mk  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../../..'))
ASSET_DIR = os.path.join(ROOT, 'frontend/apps/child/assets/knowledge-universe')
OUT = os.path.join(ROOT, 'frontend/apps/child/public/models/knowledge-universe')
os.makedirs(OUT, exist_ok=True)

# ---- design parameters (metres) -------------------------------------------------
BEVEL = 0.012
SEGMENTS = 20
PALETTE = {
    'mint': (0.31, 0.67, 0.46),
    'lake': (0.19, 0.48, 0.67),
    'cream': (0.92, 0.79, 0.52),
    'coral': (0.78, 0.33, 0.24),
    'lavender': (0.48, 0.36, 0.69),
    'stone': (0.64, 0.54, 0.39),
    'stone_light': (0.78, 0.69, 0.53),
    'cocoa': (0.24, 0.13, 0.07),
    'leaf': (0.18, 0.45, 0.26),
    'gold': (0.82, 0.58, 0.20),
    'paper': (0.88, 0.82, 0.68),
}
ROOF = {
    'chinese': 'coral', 'mathematics': 'lake', 'english': 'lavender',
    'ethics_law': 'cream', 'art': 'coral', 'pe_health': 'mint',
    'personal_social': 'cream', 'information_technology': 'lake',
}

_MATS = {}


def mat(key, rough=0.74, metal=0.0):
    name = f'ku_{key}_{int(rough * 100)}_{int(metal * 100)}'
    cached = _MATS.get(name)
    if cached is not None:
        try:
            if cached.name in bpy.data.materials:
                return cached
        except ReferenceError:
            pass
    color = PALETTE.get(key, PALETTE['stone'])
    material = mk.material(name, color, roughness=rough, metallic=metal,
                           variation=0.09, bump=0.05, scale=7)
    _MATS[name] = material
    return material


class Kit:
    def __init__(self, name):
        self.collection = mk.collection(name)
        self.export_objects = []

    def _attach(self, obj, material, bevel=BEVEL, smooth=False):
        obj.data.materials.append(material)
        if bevel:
            mk.finish(obj, bevel=bevel, segments=2, angle=28)
        elif smooth:
            mk.shade_smooth(obj)
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        self.collection.objects.link(obj)
        self.export_objects.append(obj)
        return obj

    def box(self, name, size, loc, material, rot=(0, 0, 0), bevel=BEVEL):
        return self._attach(mk.box(name, size, loc, rot), material, bevel)

    def cyl(self, name, radius, depth, loc, material, radius_top=None,
            seg=SEGMENTS, rot=(0, 0, 0), bevel=BEVEL * 0.7):
        return self._attach(mk.cylinder(name, radius, depth, loc, rot, seg,
                                        radius_top=radius_top), material, bevel)

    def sphere(self, name, radius, loc, material, seg=SEGMENTS):
        return self._attach(mk.sphere(name, radius, loc, segments=seg,
                                      rings=max(8, seg // 2)), material, 0, True)

    def tube(self, name, points, radius, material):
        return self._attach(mk.tube(name, points, radius, coll=None), material,
                            0, True)

    def export(self, filename):
        for obj in bpy.context.scene.objects:
            obj.select_set(False)
        for obj in self.export_objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = self.export_objects[0]
        path = os.path.join(OUT, filename)
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format='GLB',
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_materials='EXPORT',
            export_normals=True,
            export_tangents=False,
            export_cameras=False,
            export_lights=False,
        )
        print(f'EXPORTED: {path} ({os.path.getsize(path)} bytes)')
        return path


def _ground_pad(kit, x, y):
    return kit.cyl('GroundPad', 0.16, 0.03, (x, y, 0.015), mat('stone_light'),
                   seg=14)


def build_planet_decor():
    kit = Kit('PlanetDecor')
    positions = [
        (-1.00, 0.52), (-0.72, 0.52), (-0.44, 0.52), (-0.16, 0.52),
        (0.12, 0.52), (0.40, 0.52), (0.68, 0.52), (0.96, 0.52),
        (-0.72, -0.44), (-0.40, -0.44), (-0.08, -0.44), (0.24, -0.44),
        (0.56, -0.44), (0.88, -0.44),
    ]
    for x, y in positions:
        _ground_pad(kit, x, y)

    # Chinese: open book under a blossom tree.
    kit.box('Book', (0.36, 0.28, 0.10), (-1.00, 0.52, 0.08), mat('coral'))
    kit.box('BookPage', (0.32, 0.24, 0.035), (-1.00, 0.52, 0.135), mat('paper'), bevel=0.006)
    kit.cyl('TreeTrunk', 0.046, 0.31, (-0.72, 0.52, 0.18), mat('cocoa'), seg=12)
    kit.sphere('TreeCrown', 0.17, (-0.72, 0.52, 0.41), mat('leaf'))

    # Mathematics: rounded geometric block.
    kit.box('GeometryBlock', (0.28, 0.28, 0.28), (-0.44, 0.52, 0.17),
            mat('lake'), rot=(0, 18, 0), bevel=0.05)

    # English: letter plate with three raised bars that read as ABC at toy scale.
    kit.box('LetterPlate', (0.32, 0.07, 0.36), (-0.16, 0.52, 0.17), mat('cream'))
    for i, key in enumerate(('lavender', 'mint', 'coral')):
        kit.box(f'LetterBar_{i}', (0.055, 0.035, 0.20 + i * 0.03),
                (-0.255 + i * 0.09, 0.49, 0.17), mat(key), bevel=0.008)

    # Ethics/law: balance with a post, beam and two pans.
    kit.cyl('ScalePost', 0.035, 0.38, (0.12, 0.52, 0.21), mat('gold'), seg=12)
    kit.box('ScaleBeam', (0.49, 0.058, 0.058), (0.12, 0.52, 0.40), mat('gold'))
    for dx in (-0.18, 0.18):
        kit.cyl(f'ScalePan_{dx}', 0.075, 0.025, (0.12 + dx, 0.52, 0.31),
                mat('cream'), seg=14)
        kit.cyl(f'ScaleHanger_{dx}', 0.006, 0.10, (0.12 + dx, 0.52, 0.355),
                mat('gold'), seg=8, bevel=0)

    # Art: shallow palette with four paint dots.
    kit.cyl('Palette', 0.18, 0.065, (0.40, 0.52, 0.065), mat('paper'), seg=18)
    for i, key in enumerate(('coral', 'lake', 'mint', 'lavender')):
        a = i * math.pi / 2
        kit.sphere(f'PaintDot_{i}', 0.028,
                   (0.40 + math.cos(a) * 0.075, 0.52 + math.sin(a) * 0.075, 0.10),
                   mat(key), seg=10)

    # PE: running track with a pale inner field.
    kit.box('Track', (0.64, 0.44, 0.045), (0.68, 0.52, 0.05), mat('coral'), bevel=0.05)
    kit.box('TrackInner', (0.40, 0.24, 0.047), (0.68, 0.52, 0.065), mat('mint'), bevel=0.05)

    # Society: small community house.
    kit.box('HouseBody', (0.36, 0.32, 0.30), (0.96, 0.52, 0.18), mat('cream'))
    kit.box('HouseRoof', (0.44, 0.40, 0.16), (0.96, 0.52, 0.39), mat('coral'),
            rot=(0, 0, 0), bevel=0.07)

    # Technology: rounded robot with a lit visor.
    kit.box('RobotBody', (0.26, 0.22, 0.32), (-0.72, -0.44, 0.19), mat('lake'))
    kit.box('RobotHead', (0.22, 0.20, 0.18), (-0.72, -0.44, 0.41), mat('stone_light'))
    kit.box('RobotVisor', (0.15, 0.025, 0.06), (-0.72, -0.55, 0.42), mat('mint'), bevel=0.006)

    # Unknown-subject fallback: neutral glowing seed.
    kit.sphere('UnknownSeed', 0.095, (-0.40, -0.44, 0.13), mat('lavender'), seg=14)
    kit.export('planet-decor.glb')
    return kit


def build_island_landmarks():
    kit = Kit('IslandLandmarks')
    kit.cyl('IslandRock', 0.42, 0.46, (0, 0, 0.23), mat('stone'), radius_top=0.36, seg=14)
    kit.cyl('IslandGrass', 0.44, 0.13, (0, 0, 0.49), mat('mint'), seg=18)
    kit.cyl('IslandSoil', 0.36, 0.13, (0, 0, 0.0), mat('cocoa'), radius_top=0.40, seg=14)
    for i, key in enumerate(('chinese', 'mathematics', 'english', 'ethics_law',
                             'art', 'pe_health', 'personal_social', 'information_technology')):
        a = i * math.tau / 8
        x, y = math.cos(a) * 0.24, math.sin(a) * 0.24
        color = mat(ROOF[key], 0.68)
        kit.cyl(f'Landmark_{key}', 0.085, 0.14 + (i % 3) * 0.05,
                (x, y, 0.60 + (i % 3) * 0.025), color, radius_top=0.04, seg=12)
    kit.export('island-landmarks.glb')
    return kit


def build_stage_stations():
    kit = Kit('StageStations')
    kit.box('StagePath', (1.25, 0.28, 0.055), (0, 0, 0.025), mat('stone_light'), bevel=0.06)
    # Three milestones occupy one path; the gate is taller but stays on the same island.
    kit.cyl('StageBasic', 0.12, 0.32, (-0.42, 0, 0.18), mat('mint'), seg=12)
    kit.sphere('StageBasicOrb', 0.06, (-0.42, 0, 0.38), mat('cream'), seg=10)
    kit.cyl('StageAdvanced', 0.13, 0.40, (0, 0, 0.23), mat('lake'), radius_top=0.06, seg=14)
    kit.sphere('StageAdvancedOrb', 0.07, (0, 0, 0.47), mat('cream'), seg=10)
    for dx in (-0.11, 0.11):
        kit.box(f'StageChallengePost_{dx}', (0.055, 0.09, 0.36),
                (0.42 + dx, 0, 0.21), mat('lavender'))
    kit.box('StageChallenge', (0.30, 0.11, 0.07), (0.42, 0, 0.41), mat('coral'), bevel=0.022)
    kit.export('stage-stations.glb')
    return kit


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mk.reset_scene()
    build_planet_decor()
    build_island_landmarks()
    build_stage_stations()
    # Keep one reviewable source scene with all three named collections.
    path = os.path.join(ASSET_DIR, 'model.blend')
    bpy.ops.wm.save_as_mainfile(filepath=path)
    print(f'BLEND: {path}')
    manifest = {
        'assets': [
            'planet-decor.glb', 'island-landmarks.glb', 'stage-stations.glb',
        ],
        'materials': sorted(_MATS),
        'collections': ['PlanetDecor', 'IslandLandmarks', 'StageStations'],
        'generator': 'frontend/apps/child/assets/knowledge-universe/build_assets.py',
    }
    with open(os.path.join(ASSET_DIR, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print('MANIFEST:', manifest)


if __name__ == '__main__':
    main()
