import sys, os
import bpy
sys.path.insert(0, '/Users/vincentruan/.claude/skills/blender-modeler/scripts')
import modelkit as mk

mk.reset_scene()
OUT = os.environ.get('CASTLE_MODEL_OUT', 'frontend/apps/child/public/models/castle')
os.makedirs(OUT, exist_ok=True)

def mat(name, rgb, rough=0.72, metal=0.0):
    return mk.material(name, rgb, roughness=rough, metallic=metal, variation=0.14, bump=0.22, scale=6)

STONE = mat('stone_cream', (0.78, 0.69, 0.52))
STONE_LIGHT = mat('stone_light', (0.91, 0.82, 0.64))
WOOD = mat('wood_warm', (0.36, 0.21, 0.12))
DARK_WOOD = mat('wood_dark', (0.23, 0.13, 0.08))
GOLD = mat('gold_soft', (0.69, 0.48, 0.18), 0.36, 0.45)
GLASS = mat('window_warm', (0.95, 0.76, 0.38), 0.45)
SHINGLE = mat('shingle', (0.38, 0.24, 0.16))
CREAM = mat('paper', (0.96, 0.90, 0.75))
ROOF = {
 'chinese': mat('roof_chinese', (0.70, 0.30, 0.38), 0.56),
 'mathematics': mat('roof_math', (0.20, 0.38, 0.68), 0.52),
 'english': mat('roof_english', (0.42, 0.30, 0.65), 0.54),
 'ethics_law': mat('roof_ethics', (0.73, 0.51, 0.20), 0.55),
 'art': mat('roof_art', (0.62, 0.32, 0.57), 0.55),
 'pe_health': mat('roof_pe', (0.24, 0.55, 0.38), 0.55),
 'personal_social': mat('roof_social', (0.72, 0.45, 0.24), 0.55),
 'information_technology': mat('roof_it', (0.18, 0.50, 0.59), 0.48),
}

def add(coll, obj, material, bevel=0.025):
    obj.data.materials.append(material)
    if bevel:
        mk.finish(obj, bevel=bevel, segments=2, angle=35)
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    coll.objects.link(obj)
    return obj

def box(coll, name, size, loc, m, bevel=0.025):
    return add(coll, mk.box(name, size, loc), m, bevel)

def cyl(coll, name, r, h, loc, m, rt=None, seg=20, bevel=0.015):
    return add(coll, mk.cylinder(name, r, h, loc, radius_top=rt, segments=seg), m, bevel)

def sph(coll, name, r, loc, m, seg=14):
    return add(coll, mk.sphere(name, r, loc, segments=seg, rings=10), m, 0)

def roof(coll, name, w, d, thick, y, z, material, slope=0.42):
    # A real gabled roof: two thick, tilted planes plus ridge cap and eaves.
    half = w / 2
    for side in (-1, 1):
        panel = box(coll, f'{name}_slope_{side}', (half + 0.08, thick, d + 0.18), (side * half / 2, y, z), material)
        panel.rotation_euler.y = side * slope
        add(coll, mk.box(f'{name}_eave_{side}', (half + 0.2, 0.08, d + 0.34), (side * half / 2, y - thick / 2, z)), DARK_WOOD, 0.01)
    box(coll, f'{name}_ridge', (0.22, 0.22, d + 0.34), (0, y + 0.18, z), GOLD, 0.01)

def tower(coll, prefix, x, z, r, h, key):
    cyl(coll, f'{prefix}_base', r * 1.16, 0.24, (x, z, 0.12), STONE_LIGHT, seg=24)
    cyl(coll, f'{prefix}_body', r, h, (x, z, h / 2 + 0.24), STONE, seg=24)
    cyl(coll, f'{prefix}_band', r * 1.08, 0.16, (x, z, h + 0.16), GOLD, seg=24)
    cyl(coll, f'{prefix}_cap', r * 1.24, 0.18, (x, z, h + 0.36), ROOF[key], rt=r * 0.84, seg=24)
    cyl(coll, f'{prefix}_spire', r * 0.68, h * 0.72, (x, z, h + 0.36 + h * 0.36), ROOF[key], rt=0.03, seg=20)
    sph(coll, f'{prefix}_orb', 0.1, (x, z, h + 0.36 + h * 0.75), GOLD)
    for a in (0.25, 1.35, 2.45, 3.55, 4.65, 5.75):
        px, py = x + r * 1.01 * __import__('math').cos(a), z + r * 1.01 * __import__('math').sin(a)
        box(coll, f'{prefix}_window_{a:.1f}', (0.24, 0.42, 0.08), (px, py, h * 0.62), GLASS, 0.01)

def door(coll, x, y, w=0.9, h=1.35):
    box(coll, 'door_frame', (w + 0.24, 0.18, h + 0.28), (x, y, h / 2 + 0.14), STONE_LIGHT)
    box(coll, 'door_panel', (w, 0.13, h), (x, y + 0.01, h / 2 + 0.1), DARK_WOOD)
    cyl(coll, 'door_arch', w / 2, 0.13, (x, y, h + 0.08), GOLD, seg=18).rotation_euler.x = 1.5708
    sph(coll, 'door_knob', 0.06, (x + w * 0.3, y + 0.08, h * 0.52), GOLD)

def window_row(coll, xs, y, z):
    for x in xs:
        box(coll, f'win_frame_{x}', (0.44, 0.12, 0.66), (x, y, z), STONE_LIGHT)
        box(coll, f'win_glass_{x}', (0.28, 0.14, 0.46), (x, y + 0.01, z), GLASS)

def central_keep():
    c = mk.collection('CentralKeep')
    cyl(c, 'plaza', 4.8, 0.32, (0, 0, 0.16), STONE_LIGHT, seg=48)
    box(c, 'hall', (5.2, 3.6, 2.9), (0, 0.35, 1.75), STONE)
    box(c, 'hall_trim', (5.5, 3.75, 3.05), (0, 0.35, 1.75), STONE_LIGHT)
    box(c, 'hall_front', (5.2, 0.2, 2.9), (0, 0.35, 3.3), STONE)
    box(c, 'upper_keep', (2.9, 2.5, 4.8), (0, -0.45, 3.5), STONE_LIGHT)
    roof(c, 'keep_roof', 3.3, 2.8, 0.16, 6.1, -0.45, ROOF['mathematics'])
    for x in (-3.55, 3.55): tower(c, 'keep_turret', x, -0.15, 0.62, 3.8, 'mathematics')
    for x in (-1.65, 0, 1.65): tower(c, 'rear_turret', x, -2.9, 0.5, 2.7, 'mathematics')
    door(c, 0, 3.45, 1.5, 1.8)
    window_row(c, [-1.8, 1.8], 2.38, 3.38)
    box(c, 'book_plaque', (2.5, 0.18, 0.85), (0, 4.2, 3.42), DARK_WOOD)
    for side in (-1, 1):
        p = box(c, f'book_page_{side}', (1.0, 0.12, 0.62), (side * 0.5, 4.34, 3.42), CREAM)
        p.rotation_euler.y = side * 0.18
    sph(c, 'crystal', 0.26, (0, 4.7, 3.45), GLASS, 16)
    return c

def subject_base(c, key):
    cyl(c, 'plot', 2.35, 0.24, (0, 0, 0.12), STONE_LIGHT, seg=36)
    box(c, 'body', (2.8, 2.2, 2.0), (0, 0, 1.25), STONE)
    roof(c, 'main_roof', 3.0, 2.2, 0.14, 2.5, 0, ROOF[key])
    door(c, 0, 1.12, 0.75, 1.1)
    window_row(c, [-0.85, 0.85], 1.45, 1.15)

def chinese():
    c = mk.collection('ChinesePavilion'); subject_base(c, 'chinese')
    for x in (-1.1, 1.1):
        cyl(c, f'column_{x}', 0.11, 1.9, (x, 1.2, 2.0), DARK_WOOD, seg=12)
        sph(c, f'blossom_{x}', 0.34, (x, 1.2, 3.0), mat('blossom', (0.89,0.55,0.65)))
    box(c, 'upper_eave', (2.8, 0.14, 2.3), (0, 0, 2.95), ROOF['chinese'])
    roof(c, 'upper_roof', 2.5, 2.0, 0.14, 3.35, 0, ROOF['chinese'])
    box(c, 'scroll', (0.9, 0.12, 1.0), (0, 1.28, 2.04), CREAM)
    return c

def math():
    c = mk.collection('MathAcademy'); subject_base(c, 'mathematics')
    cyl(c, 'dome', 1.25, 0.8, (0, 0, 3.1), ROOF['mathematics'], rt=0.55, seg=28)
    cyl(c, 'protractor', 1.0, 0.14, (0, 1.3, 2.55), GOLD, seg=28).rotation_euler.x = 1.5708
    tri = cyl(c, 'triangle', 0.6, 0.12, (0, 1.35, 2.75), CREAM, seg=3)
    tri.rotation_euler.x = 1.5708
    return c

def english():
    c = mk.collection('EnglishTower'); subject_base(c, 'english')
    tower(c, 'chapter_tower', 0, -0.4, 0.85, 2.6, 'english')
    for i, ch in enumerate('ABC'):
        box(c, f'letter_{ch}', (0.26, 0.1, 0.38), ((i-1)*0.42, 1.45, 1.18), CREAM)
    return c

def ethics():
    c = mk.collection('EthicsHall'); subject_base(c, 'ethics_law')
    cyl(c, 'dome', 1.2, 0.72, (0, 0, 2.95), ROOF['ethics_law'], rt=0.45, seg=28)
    cyl(c, 'scale_pole', 0.06, 1.6, (0, 1.35, 3.3), GOLD, seg=10)
    box(c, 'scale_beam', (1.6, 0.08, 0.08), (0, 1.35, 3.85), GOLD)
    for x in (-0.7, 0.7):
        cyl(c, f'scale_pan_{x}', 0.24, 0.07, (x, 1.35, 3.45), CREAM, seg=16)
    return c

def art():
    c = mk.collection('ArtAtelier'); subject_base(c, 'art')
    cyl(c, 'dome', 1.2, 0.76, (0, 0, 3.0), ROOF['art'], rt=0.52, seg=28)
    cyl(c, 'palette', 0.76, 0.12, (0, 1.32, 2.7), CREAM, seg=24).rotation_euler.x = 1.5708
    for i, color in enumerate([(0.85,0.34,0.40),(0.92,0.75,0.30),(0.35,0.60,0.82)]):
        sph(c, f'paint_{i}', 0.13, ((i-1)*0.38, 1.4, 2.7 + (i%2)*0.22), mat(f'paint_{i}', color))
    return c

def pe():
    c = mk.collection('Stadium'); subject_base(c, 'pe_health')
    cyl(c, 'field', 1.65, 0.28, (0, 0, 2.75), ROOF['pe_health'], seg=32)
    cyl(c, 'track', 1.9, 0.12, (0, 0, 2.92), CREAM, seg=32)
    sph(c, 'ball', 0.58, (0, 0, 3.5), CREAM, 20)
    for x in (-1.75, 1.75):
        cyl(c, f'flagpole_{x}', 0.05, 1.3, (x, 0, 2.85), DARK_WOOD, seg=8)
        box(c, f'flag_{x}', (0.46, 0.07, 0.32), (x+0.22, 0, 3.36), ROOF['pe_health'])
    return c

def social():
    c = mk.collection('CivicHall'); subject_base(c, 'personal_social')
    box(c, 'civic_hall', (3.3, 1.9, 1.85), (0, 0, 2.7), STONE_LIGHT)
    roof(c, 'civic_roof', 3.5, 2.1, 0.14, 3.85, 0, ROOF['personal_social'])
    for x in (-0.9, 0.9):
        cyl(c, f'column_{x}', 0.12, 1.5, (x, 1.22, 2.5), DARK_WOOD, seg=12)
        sph(c, f'figure_{x}', 0.2, (x, 1.25, 3.4), CREAM)
    return c

def tech():
    c = mk.collection('TechObservatory'); subject_base(c, 'information_technology')
    cyl(c, 'base', 1.25, 1.0, (0, 0, 2.65), STONE_LIGHT, seg=24)
    sph(c, 'dome', 1.2, (0, 0, 3.35), GLASS, 28)
    cyl(c, 'antenna', 0.06, 1.3, (0, 0, 4.7), GOLD, seg=8)
    sph(c, 'orb', 0.16, (0, 0, 5.4), GOLD)
    box(c, 'screen', (1.3, 0.12, 0.7), (0, 1.35, 2.35), DARK_WOOD)
    return c

# glTF export drops the node-group's base colour, which shipped every landmark
# as flat white. Stamp the palette into each GLB's materials after export so the
# subject roof colours survive the round trip.
import json as _json
import struct as _struct

_SRGB_PALETTE = {
    'stone_cream': (0.78, 0.69, 0.52), 'stone_light': (0.91, 0.82, 0.64),
    'wood_warm': (0.36, 0.21, 0.12), 'wood_dark': (0.23, 0.13, 0.08),
    'gold_soft': (0.69, 0.48, 0.18), 'window_warm': (0.95, 0.76, 0.38),
    'shingle': (0.38, 0.24, 0.16), 'paper': (0.96, 0.90, 0.75),
    'roof_chinese': (0.70, 0.30, 0.38), 'roof_math': (0.20, 0.38, 0.68),
    'roof_english': (0.42, 0.30, 0.65), 'roof_ethics': (0.73, 0.51, 0.20),
    'roof_art': (0.62, 0.32, 0.57), 'roof_pe': (0.24, 0.55, 0.38),
    'roof_social': (0.72, 0.45, 0.24), 'roof_it': (0.18, 0.50, 0.59),
    'blossom': (0.89, 0.55, 0.65), 'paint_0': (0.85, 0.34, 0.40),
    'paint_1': (0.92, 0.75, 0.30), 'paint_2': (0.35, 0.60, 0.82),
}
_DEFAULT_RGB = (0.85, 0.78, 0.64)


def _to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def patch_glb_materials(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, _ = _struct.unpack('<4sII', data[:12])
    if magic != b'glTF' or version != 2:
        raise ValueError(f'not a GLB v2 file: {path}')
    json_len, _json_type = _struct.unpack('<II', data[12:20])
    doc = _json.loads(data[20:20 + json_len])
    rest = data[20 + json_len:]
    for material in doc.get('materials', []):
        pbr = material.setdefault('pbrMetallicRoughness', {})
        if 'baseColorFactor' in pbr:
            continue
        name = material.get('name', '').split('.')[0]
        rgb = _SRGB_PALETTE.get(name) or _SRGB_PALETTE.get(material.get('name', ''), _DEFAULT_RGB)
        pbr['baseColorFactor'] = [round(_to_linear(c), 5) for c in rgb] + [1.0]
        pbr.setdefault('roughnessFactor', 0.55 if name.startswith('gold') else 0.78)
    payload = _json.dumps(doc, separators=(',', ':')).encode('utf-8')
    payload += b' ' * ((4 - len(payload) % 4) % 4)
    out = _struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(payload) + len(rest))
    out += _struct.pack('<II', len(payload), 0x4E4F534A) + payload + rest
    with open(path, 'wb') as handle:
        handle.write(out)


collections = [central_keep(), chinese(), math(), english(), ethics(), art(), pe(), social(), tech()]
for obj in list(bpy.context.scene.objects):
    if obj.type == 'MESH':
        mk.apply_modifiers(obj)
for c, filename in zip(collections, ['central-keep.glb','chinese.glb','mathematics.glb','english.glb','ethics_law.glb','art.glb','pe_health.glb','personal_social.glb','information_technology.glb']):
    bpy.ops.object.select_all(action='DESELECT')
    for o in c.objects: o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(c.objects))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, filename), export_format='GLB', use_selection=True, export_apply=False, export_materials='EXPORT')
for filename in ['central-keep.glb', 'chinese.glb', 'mathematics.glb', 'english.glb',
                 'ethics_law.glb', 'art.glb', 'pe_health.glb', 'personal_social.glb',
                 'information_technology.glb']:
    patch_glb_materials(os.path.join(OUT, filename))

print({'meshes': sum(len(c.objects) for c in collections), 'glbs': len(collections)})
