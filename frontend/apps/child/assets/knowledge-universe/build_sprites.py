"""Render transparent 2.5D sprites from the knowledge-universe Blender kit.

Run headless:
    python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
      --script frontend/apps/child/assets/knowledge-universe/build_sprites.py \
      --blend frontend/apps/child/assets/knowledge-universe/model.blend \
      --mode none --timeout 300

The existing model.blend is the source of truth. This script never modifies or
saves it; it only renders transparent PNGs and writes a runtime manifest.
"""
import json
import math
import os

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../../..'))
ASSET_DIR = os.path.join(ROOT, 'frontend/apps/child/assets/knowledge-universe')
SPRITE_DIR = os.path.join(ROOT, 'frontend/apps/child/public/models/knowledge-universe/sprites')
TS_MANIFEST = os.path.join(ROOT, 'frontend/apps/child/src/components/learning/knowledgeUniverse/spriteManifest.ts')
os.makedirs(SPRITE_DIR, exist_ok=True)

RESOLUTION = 512
SAMPLES = int(os.environ.get('KU_SPRITE_SAMPLES', '48'))
MARGIN = 1.22

# Camera azimuth (radians) measured from the -Y front view.  A 3/4 view reads
# far better for miniature dioramas; 0 keeps a dead-on front view.
POSE = math.radians(float(os.environ.get('KU_SPRITE_POSE', '14')))
ELEVATION = math.radians(float(os.environ.get('KU_SPRITE_ELEV', '26')))

GROUPS = [
    ('hero-globe', ['HeroGlobe_']),
    ('subject-symbol-chinese', ['SubjectSymbolIcon_chinese_']),
    ('subject-symbol-mathematics', ['SubjectSymbolIcon_mathematics_']),
    ('subject-symbol-english', ['SubjectSymbolIcon_english_']),
    ('subject-symbol-ethics_law', ['SubjectSymbolIcon_ethics_law_']),
    ('subject-symbol-art', ['SubjectSymbolIcon_art_']),
    ('subject-symbol-pe_health', ['SubjectSymbolIcon_pe_health_']),
    ('subject-symbol-personal_social', ['SubjectSymbolIcon_personal_social_']),
    ('subject-symbol-information_technology', ['SubjectSymbolIcon_information_technology_']),
    ('subject-chinese', ['Subject_chinese_']),
    ('subject-mathematics', ['Subject_mathematics_']),
    ('subject-english', ['Subject_english_']),
    ('subject-ethics_law', ['Subject_ethics_law_']),
    ('subject-art', ['Subject_art_']),
    ('subject-pe_health', ['Subject_pe_health_']),
    ('subject-personal_social', ['Subject_personal_social_']),
    ('subject-information_technology', ['Subject_information_technology_']),
    ('domain-fractions', ['Domain_Fractions_']),
    ('domain-decimal', ['Domain_Decimal_']),
    ('domain-percentage', ['Domain_Percentage_']),
    ('domain-ratio', ['Domain_Ratio_']),
    ('domain-geometry', ['Domain_Geometry_']),
    ('domain-measurement', ['Domain_Measurement_']),
    ('domain-number', ['Domain_Number_']),
    ('closeup-cottage', ['CloseUp_Cottage_']),
    ('closeup-dome', ['CloseUp_Dome_']),
    ('closeup-gate', ['CloseUp_Gate_']),
    ('closeup-monument', ['CloseUp_FractionMonument_']),
]


def _srgb_to_linear(c):
    """Convert an sRGB display colour to linear so the render matches the palette."""
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c)


def _mat(name, color, metallic=0.0, roughness=0.42, emission=None):
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    lin = _srgb_to_linear(color)
    material.diffuse_color = (*lin, 1.0)
    material.use_nodes = True
    bsdf = next((node for node in material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*lin, 1.0)
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = roughness
        if emission:
            bsdf.inputs['Emission Color'].default_value = (*_srgb_to_linear(emission), 1.0)
            bsdf.inputs['Emission Strength'].default_value = 0.18
    return material


def _mesh_obj(name, vertices, faces, material, location=(0, 0, 0)):
    mesh = bpy.data.meshes.new(f'{name}_mesh')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    obj.data.materials.append(material)
    return obj


def _box(name, size, location, material, bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    if bevel > 0:
        modifier = obj.modifiers.new('Bevel', 'BEVEL')
        modifier.width = min(bevel, min(size) * 0.24)
        modifier.segments = 3
        obj.modifiers.new('WeightedNormal', 'WEIGHTED_NORMAL')
    return obj


def _cylinder(name, radius, depth, location, material, vertices=24, rotation=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location)
    obj = bpy.context.object
    obj.name = name
    if rotation:
        obj.rotation_euler = rotation
    obj.data.materials.append(material)
    bevel = obj.modifiers.new('Bevel', 'BEVEL')
    bevel.width = min(0.035, depth * 0.2, max(radius * 0.18, 0.002))
    bevel.segments = 3
    obj.modifiers.new('WeightedNormal', 'WEIGHTED_NORMAL')
    return obj


def _disc_facing_camera(name, radius, depth, location, material, vertices=48):
    """Disc in the XZ plane, facing the -Y sprite camera."""
    return _cylinder(name, radius, depth, location, material, vertices=vertices,
                     rotation=(math.pi / 2, 0, 0))



def _mesh_facing_camera(name, points, material, y=-0.3):
    vertices = [(x, y, z) for x, z in points]
    faces = [tuple(range(len(points))), tuple(reversed(range(len(points))))]
    return _mesh_obj(name, vertices, faces, material)


def _create_symbol_geometry():
    subjects = [
        ('chinese', (0.96, 0.34, 0.29), 'book'),
        ('mathematics', (0.30, 0.66, 0.98), 'triangle'),
        ('english', (0.96, 0.72, 0.22), 'letters'),
        ('ethics_law', (0.76, 0.66, 0.96), 'balance'),
        ('art', (0.98, 0.42, 0.62), 'palette'),
        ('pe_health', (0.26, 0.78, 0.57), 'track'),
        ('personal_social', (0.96, 0.54, 0.27), 'house'),
        ('information_technology', (0.36, 0.72, 0.98), 'robot'),
    ]
    ink = _mat('SpriteSymbolIconInk', (0.10, 0.12, 0.26), roughness=0.45)
    gold = _mat('SpriteSymbolIconGold', (0.98, 0.70, 0.20), metallic=0.28, roughness=0.3, emission=(0.5, 0.28, 0.03))

    for subject, color, kind in subjects:
        prefix = f'SubjectSymbolIcon_{subject}_'
        material = _mat(f'SpriteSymbolIcon_{subject}', color, roughness=0.3, emission=color)
        if kind == 'book':
            for side in (-0.28, 0.28):
                _box(f'{prefix}Cover_{side}', (0.48, 0.16, 0.82), (side, 0, 0.08), material, 0.05)
            _box(f'{prefix}Spine', (0.1, 0.18, 0.86), (0, -0.06, 0.08), ink, 0.03)
        elif kind == 'triangle':
            _mesh_facing_camera(f'{prefix}Triangle', [(-0.66, -0.48), (0.66, -0.48), (0, 0.62)], material, 0)
            _disc_facing_camera(f'{prefix}Compass', 0.22, 0.12, (0.34, -0.08, -0.2), ink)
        elif kind == 'letters':
            _box(f'{prefix}Book', (1.12, 0.16, 0.62), (0, 0, 0), material, 0.06)
            for idx, offset in enumerate((-0.34, 0, 0.34)):
                _box(f'{prefix}Letter_{idx}', (0.16, 0.1, 0.38), (offset, -0.1, 0), ink, 0.02)
        elif kind == 'balance':
            _box(f'{prefix}Post', (0.12, 0.16, 0.86), (0, 0, 0.05), material, 0.04)
            _box(f'{prefix}Beam', (1.32, 0.14, 0.1), (0, -0.04, 0.5), gold, 0.03)
            for side in (-0.54, 0.54):
                _disc_facing_camera(f'{prefix}Pan_{side}', 0.24, 0.1, (side, -0.08, 0.12), material)
        elif kind == 'palette':
            _disc_facing_camera(f'{prefix}Palette', 0.66, 0.16, (0, 0, 0), material)
            _disc_facing_camera(f'{prefix}Thumb', 0.16, 0.1, (0.3, -0.12, 0.3), ink)
            for idx, (x, z) in enumerate(((-0.36, 0.26), (-0.08, 0.42), (0.28, 0.18), (-0.28, -0.26))):
                _disc_facing_camera(f'{prefix}Paint_{idx}', 0.11, 0.1, (x, -0.12, z), gold)
        elif kind == 'track':
            for side in (-0.34, 0.34):
                _box(f'{prefix}Lane_{side}', (0.1, 0.14, 0.78), (side, 0, 0), material, 0.03)
            _disc_facing_camera(f'{prefix}Ball', 0.24, 0.14, (0, -0.12, -0.16), ink)
        elif kind == 'house':
            _box(f'{prefix}House', (0.78, 0.18, 0.54), (0, 0, -0.1), material, 0.05)
            _mesh_facing_camera(f'{prefix}Roof', [(-0.52, 0.18), (0.52, 0.18), (0, 0.62)], gold, -0.1)
            _box(f'{prefix}Door', (0.18, 0.12, 0.26), (0, -0.16, -0.22), ink, 0.02)
        elif kind == 'robot':
            _box(f'{prefix}Head', (0.74, 0.18, 0.54), (0, 0, 0.08), material, 0.07)
            for side in (-0.18, 0.18):
                _disc_facing_camera(f'{prefix}Eye_{side}', 0.09, 0.1, (side, -0.14, 0.14), ink)
            _box(f'{prefix}Antenna', (0.08, 0.1, 0.34), (0, 0, 0.56), gold, 0.02)


def _create_hero_globe():
    ocean = _mat('SpriteHeroOcean', (0.28, 0.68, 0.88), roughness=0.26, emission=(0.06, 0.16, 0.26))
    land = _mat('SpriteHeroLand', (0.32, 0.78, 0.34), roughness=0.42, emission=(0.06, 0.16, 0.04))
    land2 = _mat('SpriteHeroLand2', (0.55, 0.82, 0.40), roughness=0.42, emission=(0.06, 0.16, 0.04))
    gold = _mat('SpriteHeroGold', (0.98, 0.72, 0.18), metallic=0.4, roughness=0.26, emission=(0.5, 0.28, 0.02))
    purple = _mat('SpriteHeroPurple', (0.44, 0.42, 0.92), roughness=0.3, emission=(0.12, 0.1, 0.32))
    cream = _mat('SpriteHeroCream', (0.99, 0.94, 0.82), roughness=0.36)
    trunk = _mat('SpriteHeroTrunk', (0.42, 0.30, 0.22), roughness=0.8)
    pine = _mat('SpriteHeroPine', (0.18, 0.44, 0.28), roughness=0.8)
    white = _mat('SpriteHeroCloud', (1.0, 0.99, 0.95), roughness=0.5, emission=(0.2, 0.2, 0.2))

    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=28, radius=1.18, location=(0, 0, 0))
    globe = bpy.context.object
    globe.name = 'HeroGlobe_Sphere'
    globe.data.materials.append(ocean)

    # Continental land shelves hugging the sphere front.
    shelves = [
        ((-0.46, -0.82, 0.40), (0.44, 0.18, 0.26)),
        ((0.44, -0.80, 0.52), (0.34, 0.16, 0.20)),
        ((0.06, -0.86, -0.46), (0.40, 0.16, 0.24)),
        ((-0.10, -0.90, 0.04), (0.30, 0.15, 0.20)),
        ((0.60, -0.72, -0.10), (0.22, 0.13, 0.16)),
        ((-0.70, -0.66, -0.18), (0.20, 0.12, 0.15)),
    ]
    for idx, (loc, scale) in enumerate(shelves):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=loc)
        island = bpy.context.object
        island.name = f'HeroGlobe_Land_{idx}'
        island.scale = scale
        island.data.materials.append(land if idx % 2 == 0 else land2)
    # Tiny trees on a couple of shelves.
    for idx, (tx, tz) in enumerate(((-0.50, 0.48), (-0.36, 0.44), (0.42, 0.58), (0.52, 0.48),
                                    (0.10, -0.40), (-0.02, -0.50))):
        ty = -0.96
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.016, depth=0.06, location=(tx, ty, tz + 0.02))
        t = bpy.context.object
        t.name = f'HeroGlobe_TreeTrunk_{idx}'
        t.data.materials.append(trunk)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.05, location=(tx, ty, tz + 0.075))
        c = bpy.context.object
        c.name = f'HeroGlobe_TreeTop_{idx}'
        c.scale = (1, 1, 1.25)
        c.data.materials.append(pine)
    # Set-square emblem (the mathematics symbol) standing on a small podium.
    _disc_facing_camera('HeroGlobe_Podium', 0.34, 0.12, (-0.02, -1.10, 0.20), cream)
    _mesh_facing_camera('HeroGlobe_SetSquare', [(-0.42, -0.02), (0.42, -0.02), (0.0, 0.52)], purple, -1.16)
    _mesh_facing_camera('HeroGlobe_SetSquareInner', [(-0.24, 0.02), (0.02, 0.02), (0.0, 0.26)], gold, -1.18)
    # Clouds drifting around the globe.
    for idx, (cx, cz, cs) in enumerate(((-0.9, 0.3, 0.16), (0.95, -0.2, 0.13), (0.5, 0.9, 0.12),
                                        (-0.6, -0.8, 0.11))):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=cs, location=(cx, -0.85, cz))
        cl = bpy.context.object
        cl.name = f'HeroGlobe_Cloud_{idx}'
        cl.scale = (1.3, 0.7, 0.55)
        cl.data.materials.append(white)
    # Orbital rings.
    for idx, (radius, rotation, mat) in enumerate([
        (1.62, (math.pi / 2, 0, math.radians(12)), gold),
        (1.46, (math.pi / 2, 0, math.radians(-18)), cream),
    ]):
        bpy.ops.mesh.primitive_torus_add(
            major_segments=48, minor_segments=8, major_radius=radius, minor_radius=0.035,
            location=(0, -0.1, 0), rotation=rotation,
        )
        ring = bpy.context.object
        ring.name = f'HeroGlobe_Ring_{idx}'
        ring.data.materials.append(mat)


# Sprite-only composition: the runtime quad shows a small island with a big
# subject landmark (see reference.png). The GLB kit keeps its 1:1 modelling
# scale, so this transform is applied only in the offline sprite renderer.
SUBJECT_EMPHASIS = float(os.environ.get('KU_SPRITE_ISLAND_FACTOR', '1.0'))
SUBJECT_HERO_PARTS = {
    'chinese': ('Book', 'Pagoda'),
    'mathematics': ('Globe', 'SetSquare', 'Ruler', 'Cube', 'SphereProp', 'Cone'),
    'english': ('BookStack', 'BookPages', 'Block', 'BlockFace'),
    'ethics_law': ('Scale', 'Pillar'),
    'art': ('Easel', 'Canvas', 'Painting', 'Palette', 'Paint_', 'Brush'),
    'pe_health': ('Track', 'Pitch', 'Goal', 'Ball', 'Flag', 'Bottle', 'Towel'),
    'personal_social': ('Hall', 'Tower', 'Belfry', 'Clock', 'House_', 'HouseRoof', 'HouseWin'),
    'information_technology': ('Dome', 'Telescope', 'Robot', 'Solar', 'Desk', 'Screen'),
}


def _emphasise_subject_compositions():
    """Shrink the island/greenery in the sprite, keep the hero landmark full size."""
    if SUBJECT_EMPHASIS >= 0.999:
        return
    f = SUBJECT_EMPHASIS
    for subject, hero_parts in SUBJECT_HERO_PARTS.items():
        prefix = f'Subject_{subject}_'
        island_name = f'{prefix}Island'
        for obj in bpy.data.objects:
            if not obj.name.startswith(prefix):
                continue
            if obj.name == island_name:
                obj.scale.x *= f
                obj.scale.y *= f
                continue
            obj.location.x *= f
            obj.location.y *= f
            if any(f'{prefix}{part}' in obj.name for part in hero_parts):
                # The island dome rises toward the centre; nudge hero parts up so
                # they still read as sitting on the grass after the XY shrink.
                obj.location.z += 0.02
            else:
                obj.scale.x *= f
                obj.scale.y *= f
                obj.scale.z *= f


def _objects_for(prefixes):
    selected = set()
    for obj in bpy.data.objects:
        if any(obj.name.startswith(prefix) for prefix in prefixes):
            selected.add(obj)
    return [obj for obj in selected if obj.type == 'MESH']


def _visible_only(objects):
    for obj in bpy.context.scene.objects:
        obj.hide_render = obj not in objects


def _set_world():
    world = bpy.data.worlds.get('SpriteWorld') or bpy.data.worlds.new('SpriteWorld')
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.035, 0.035, 0.06, 1)
        bg.inputs['Strength'].default_value = 0.35


def _add_area(name, location, energy, size, color):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.shape = 'DISK'
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    direction = Vector((0, 0, 0.15)) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return obj


_CAMERA_STATE = {'pose': POSE}


def _setup_camera(objects):
    scene = bpy.context.scene
    pose = _CAMERA_STATE['pose']
    points = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
    center = sum(points, Vector()) / len(points)
    size = max((max(p.x for p in points) - min(p.x for p in points)),
               (max(p.z for p in points) - min(p.z for p in points)))
    size = max(0.4, size)
    cam_data = bpy.data.cameras.new('SpriteCamera')
    cam = bpy.data.objects.new('SpriteCamera', cam_data)
    scene.collection.objects.link(cam)
    distance = size * 2.6
    cam.location = center + Vector((
        math.sin(pose) * math.cos(ELEVATION) * distance,
        -math.cos(pose) * math.cos(ELEVATION) * distance,
        math.sin(ELEVATION) * distance,
    ))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = size * MARGIN
    scene.camera = cam
    return center, size


def _setup_render():
    scene = bpy.context.scene
    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    try:
        scene.cycles.device = 'GPU'
    except Exception:
        pass
    r.resolution_x = RESOLUTION
    r.resolution_y = RESOLUTION
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    r.image_settings.color_depth = '8'
    # Keep the baked palette colours saturated: AgX desaturates the highlights
    # and leaves the little dioramas pale. Filmic keeps the warm/cool contrast
    # without flattening the mid-tones; a slight exposure trim prevents blowout.
    try:
        scene.view_settings.view_transform = 'Filmic'
        scene.view_settings.look = 'Medium Contrast'
    except TypeError:
        pass
    scene.view_settings.exposure = 0.25


def _render_group(name, prefixes):
    objects = _objects_for(prefixes)
    if not objects:
        print(f'SKIP {name}: no objects')
        return None
    _visible_only(objects)
    # Badge glyphs are authored facing -Y. A 3/4 camera collapses their thin
    # strokes into unreadable slivers, so render only these groups head-on.
    previous_pose = POSE
    if name.startswith('subject-symbol-'):
        _CAMERA_STATE['pose'] = 0.0
    else:
        _CAMERA_STATE['pose'] = previous_pose
    _setup_camera(objects)
    _set_world()
    _add_area('SpriteKey', (2.5, -4.0, 5.0), 500, 4.0, (1.0, 0.88, 0.72))
    _add_area('SpriteFill', (-4.0, -3.0, 2.0), 260, 5.0, (0.65, 0.78, 1.0))
    _add_area('SpriteRim', (0.0, 4.0, 3.0), 380, 3.0, (0.85, 0.78, 1.0))
    path = os.path.join(SPRITE_DIR, f'{name}.png')
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f'SPRITE {name} objects={len(objects)} path={path}')
    return {
        'id': name,
        'image': f'sprites/{name}.png',
        'prefixes': list(prefixes),
        'width': RESOLUTION,
        'height': RESOLUTION,
        'worldWidth': 6.2 if name == 'hero-globe' else 4.2 if name.startswith('subject-symbol-') else 5.2 if name.startswith('subject-') else 4.6,
        'worldHeight': 6.2 if name == 'hero-globe' else 4.2 if name.startswith('subject-symbol-') else 5.2 if name.startswith('subject-') else 4.6,
    }


def _remove_duplicate_sprite_only_geometry():
    """The production kit already contains HeroGlobe_* and SubjectSymbolIcon_*.

    Earlier revisions re-created simplified objects with the same prefixes when
    the .blend was already open, so Blender renamed them and both sets entered
    the sprite render. Keep the single source of truth from build_assets.py.
    """
    prefixes = ('HeroGlobe_', 'SubjectSymbolIcon_')
    removed = 0
    for obj in list(bpy.data.objects):
        if obj.name.startswith(prefixes):
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1
    if removed:
        print(f'SPRITE_SOURCE dedup removed={removed}')


def main():
    _setup_render()
    _emphasise_subject_compositions()
    entries = []
    only = set(x.strip() for x in os.environ.get('KU_SPRITE_ONLY', '').split(',') if x.strip())
    for name, prefixes in GROUPS:
        if only and name not in only:
            continue
        entry = _render_group(name, prefixes)
        if entry:
            entries.append(entry)
    manifest = {
        'generator': 'frontend/apps/child/assets/knowledge-universe/build_sprites.py',
        'source': 'frontend/apps/child/assets/knowledge-universe/model.blend',
        'resolution': RESOLUTION,
        'entries': entries,
    }
    path = os.path.join(SPRITE_DIR, 'manifest.json')
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
    entries_ts = ',\n'.join(
        "  { id: '%s', image: '%s', worldWidth: %s, worldHeight: %s }" % (
            e['id'], e['image'], e['worldWidth'], e['worldHeight'],
        )
        for e in entries
    )
    with open(TS_MANIFEST, 'w', encoding='utf-8') as handle:
        handle.write(
            '/** Generated by build_sprites.py. Do not edit by hand. */\n'
            'export interface UniverseSpriteEntry {\n'
            "  id: string\n  image: string\n  worldWidth: number\n  worldHeight: number\n}\n\n"
            'export const UNIVERSE_SPRITES: UniverseSpriteEntry[] = [\n'
            + entries_ts + '\n]\n'
        )
    print(f'SPRITE_MANIFEST {path} entries={len(entries)}')


if __name__ == '__main__':
    main()
