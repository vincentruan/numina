"""Illustrated miniature-diorama building blocks for the knowledge universe.

Split in two layers:

* Pure numpy routines (no ``bpy``) that paint surface detail -- canvas
  textures, rock strata, stone, wood, roof tiles, grass -- and a numeric
  island profile that carves the multi-tier floating rock.
* Blender helpers (``Kit``) used by ``build_assets.py``: bevelled meshes,
  lathed pots and tiered roofs, foliage clusters, flowers, boulders, pebble
  paths, walls, windows and framed plaques.

Every function that needs Blender is imported lazily at module scope, so the
painters can be unit-checked on a machine without Blender.
"""

import math
import random

import numpy as np

# ---------------------------------------------------------------------------
# Palette (sRGB, as authored on the reference board)
# ---------------------------------------------------------------------------

PALETTE = {
    'grass': (0.42, 0.70, 0.28),
    'grass_dark': (0.28, 0.52, 0.20),
    'grass_light': (0.62, 0.82, 0.36),
    'rock': (0.78, 0.70, 0.58),
    'rock_dark': (0.58, 0.49, 0.40),
    'rock_light': (0.90, 0.84, 0.73),
    'rock_warm': (0.74, 0.60, 0.48),
    'soil': (0.45, 0.32, 0.22),
    'stone': (0.80, 0.77, 0.72),
    'stone_dark': (0.58, 0.55, 0.54),
    'cream': (0.97, 0.93, 0.84),
    'paper': (0.99, 0.97, 0.91),
    'wall': (0.95, 0.80, 0.62),
    'wood': (0.52, 0.33, 0.19),
    'wood_light': (0.72, 0.52, 0.32),
    'cocoa': (0.33, 0.20, 0.13),
    'bark': (0.42, 0.30, 0.22),
    'sky_blue': (0.55, 0.78, 0.95),
    'roof_red': (0.80, 0.28, 0.23),
    'roof_teal': (0.16, 0.55, 0.55),
    'roof_violet': (0.46, 0.35, 0.72),
    'coral': (0.90, 0.42, 0.34),
    'peach': (0.96, 0.66, 0.55),
    'lake': (0.20, 0.47, 0.75),
    'mint': (0.38, 0.76, 0.55),
    'teal': (0.20, 0.60, 0.58),
    'aqua': (0.44, 0.80, 0.86),
    'lavender': (0.55, 0.44, 0.84),
    'violet': (0.42, 0.32, 0.70),
    'gold': (0.95, 0.72, 0.24),
    'amber': (0.98, 0.66, 0.16),
    'blossom': (0.97, 0.62, 0.76),
    'leaf': (0.30, 0.62, 0.30),
    'leaf_light': (0.46, 0.75, 0.34),
    'pine': (0.18, 0.44, 0.28),
    'white': (0.985, 0.965, 0.94),
    'ink': (0.16, 0.17, 0.28),
    'red': (0.85, 0.22, 0.20),
    'sky': (0.55, 0.78, 0.95),
}

FLOWER_COLORS = ['white', 'gold', 'blossom', 'coral', 'lavender']


# ---------------------------------------------------------------------------
# Numeric surface painters (no bpy).  Buffers are H x W x 4 float arrays,
# row 0 is the BOTTOM row (Blender image space).
# ---------------------------------------------------------------------------


def _grid(w, h):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return xx / max(1, w - 1), yy / max(1, h - 1)


def _mix(a, b, t):
    t = np.clip(t, 0.0, 1.0)[..., None]
    a = np.asarray(a, dtype=np.float32)
    b = np.asarray(b, dtype=np.float32)
    return a * (1.0 - t) + b * t


def value_noise(w, h, cells, seed=0):
    """Smooth tileable-ish value noise in [0, 1]."""
    rng = np.random.default_rng(seed)
    lattice = rng.random((cells + 1, cells + 1)).astype(np.float32)
    u, v = _grid(w, h)
    gx = u * cells
    gy = v * cells
    x0 = np.floor(gx).astype(int)
    y0 = np.floor(gy).astype(int)
    fx = gx - x0
    fy = gy - y0
    sx = fx * fx * (3 - 2 * fx)
    sy = fy * fy * (3 - 2 * fy)
    x1 = np.clip(x0 + 1, 0, cells)
    y1 = np.clip(y0 + 1, 0, cells)
    n00 = lattice[y0, x0]
    n10 = lattice[y0, x1]
    n01 = lattice[y1, x0]
    n11 = lattice[y1, x1]
    top = n00 * (1 - sx) + n10 * sx
    bottom = n01 * (1 - sx) + n11 * sx
    return top * (1 - sy) + bottom * sy


def paint_grass(size, seed=0, base='grass'):
    u, v = _grid(size, size)
    big = value_noise(size, size, 4, seed)
    mid = value_noise(size, size, 13, seed + 1)
    fine = value_noise(size, size, 45, seed + 2)
    t = 0.5 * big + 0.3 * mid + 0.2 * fine
    color = _mix(PALETTE['grass_dark'], PALETTE['grass_light'], t)
    # Short grass strokes: thin dark and light slashes at random spots.
    rng = np.random.default_rng(seed + 9)
    strokes = np.zeros((size, size), dtype=np.float32)
    lights = np.zeros((size, size), dtype=np.float32)
    for _ in range(size * 2):
        cx = rng.integers(1, size - 2)
        cy = rng.integers(1, size - 2)
        length = rng.integers(2, 5)
        for k in range(length):
            yy = int(np.clip(cy + k, 0, size - 1))
            xx = int(np.clip(cx + (k // 2) * rng.choice([-1, 1]), 0, size - 1))
            (strokes if rng.random() < 0.55 else lights)[yy, xx] = 1.0
    dark = np.array(PALETTE['grass_dark']) * 0.72
    light = np.array(PALETTE['grass_light']) * 1.10
    color = color * (1 - strokes[..., None] * 0.6) + dark * (strokes[..., None] * 0.6)
    color = color * (1 - lights[..., None] * 0.5) + light * (lights[..., None] * 0.5)
    return color


def paint_rock(size, seed=0):
    u, v = _grid(size, size)
    n = 0.55 * value_noise(size, size, 5, seed) + 0.45 * value_noise(size, size, 17, seed + 3)
    color = _mix(PALETTE['rock_dark'], PALETTE['rock_light'], n)
    # Horizontal sediment bands with a soft wobble.
    bands = np.sin((v * 7.0 + n * 0.8) * math.pi * 2.0)
    band_mask = np.clip((bands - 0.55) / 0.45, 0, 1)[..., None]
    color = color * (1 - band_mask * 0.35) + np.array(PALETTE['rock_warm']) * (band_mask * 0.35)
    # Vertical cracks.
    crack = np.abs(np.sin((u * 9.0 + n * 2.0) * math.pi))
    crack_mask = np.clip((0.06 - crack) / 0.06, 0, 1)[..., None] * (n[..., None] ** 2)
    color = color * (1 - crack_mask * 0.55) + np.array(PALETTE['rock_dark']) * 0.6 * (crack_mask * 0.55)
    return color


def paint_stone(size, seed=0):
    rows = 6
    cols = 4
    u, v = _grid(size, size)
    color = np.zeros((size, size, 3), dtype=np.float32)
    rng = np.random.default_rng(seed)
    row_h = 1.0 / rows
    mortar = 0.012
    for r in range(rows):
        y0 = r * row_h
        y1 = y0 + row_h
        offset = 0.5 * (r % 2) / cols
        for c in range(cols + 1):
            x0 = (c / cols + offset) % 1.0
            x1 = x0 + 1.0 / cols
            tint = 0.86 + rng.random() * 0.2
            mask = ((v >= y0 + mortar) & (v <= y1 - mortar) & (u >= x0 + mortar) & (u <= x1 - mortar))
            if x1 > 1.0:
                mask |= ((v >= y0 + mortar) & (v <= y1 - mortar) & (u <= x1 - 1.0 - mortar))
            color[mask] = np.array(PALETTE['stone']) * tint
    n = value_noise(size, size, 22, seed + 5)[..., None]
    color = color * (0.82 + 0.30 * n)
    return color


def paint_wood(size, seed=0):
    u, v = _grid(size, size)
    grain = np.sin((v * 22.0 + 0.6 * value_noise(size, size, 6, seed)) * math.pi)
    t = (grain * 0.5 + 0.5) * 0.5 + value_noise(size, size, 30, seed + 4) * 0.5
    return _mix(np.array(PALETTE['wood']) * 0.72, np.array(PALETTE['wood_light']), t)


def paint_roof(size, base='roof_red', seed=0):
    u, v = _grid(size, size)
    color = np.full((size, size, 3), PALETTE[base], dtype=np.float32)
    rows = 7
    cols = 9
    for r in range(rows):
        y0 = r / rows
        shade = 0.80 + 0.20 * (r / rows)
        mask = (v >= y0 + 0.012) & (v < y0 + 1.0 / rows - 0.010)
        color[mask] *= shade
        # Scalloped tile edges: darken the bottom two pixels of each tile row.
        lip = (v >= y0 + 0.004) & (v < y0 + 0.020)
        color[lip] *= 0.74
        offset = 0.5 * (r % 2) / cols
        col_index = np.floor(((u + offset) % 1.0) * cols)
        groove = np.abs(((u + offset) % (1.0 / cols)) - 0.0)
        seam = groove < 0.010
        color[seam & mask] *= 0.76
        color[(col_index < 0.5) & mask] *= 0.95
    n = value_noise(size, size, 40, seed + 7)[..., None]
    color = color * (0.95 + 0.10 * n)
    return color


def paint_plaster(size, base='wall', seed=0):
    n = 0.6 * value_noise(size, size, 7, seed) + 0.4 * value_noise(size, size, 28, seed + 1)
    color = np.array(PALETTE[base], dtype=np.float32)[None, None, :] * (0.93 + 0.12 * n[..., None])
    # Bottom-edge dirt gradient.
    v = _grid(size, size)[1][..., None]
    color = color * (0.88 + 0.12 * v)
    return color


def paint_water(size, seed=0):
    u, v = _grid(size, size)
    wave = 0.5 + 0.5 * np.sin((v * 9.0 + np.sin(u * 6.0) * 0.6) * math.pi)
    color = _mix(np.array(PALETTE['teal']) * 0.9, np.array(PALETTE['aqua']), wave)
    foam = np.clip((np.sin((v * 30.0 + u * 3.0) * math.pi) - 0.85) / 0.15, 0, 1) * 0.6
    color = color * (1 - foam[..., None]) + np.array(PALETTE['white']) * foam[..., None]
    return color


def paint_globe(size, seed=0):
    """Ocean-blue base with soft green land masses, for the hero planet."""
    u, v = _grid(size, size)
    n = 0.6 * value_noise(size, size, 4, seed) + 0.4 * value_noise(size, size, 9, seed + 2)
    land = (n > 0.52).astype(np.float32)
    # Blur the land mask so coasts read soft, like the painted reference.
    k = 5
    padded = np.pad(land, k, mode='edge')
    acc = np.zeros_like(land)
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            acc += padded[k + dy:k + dy + size, k + dx:k + dx + size]
    coast = acc / ((2 * k + 1) ** 2)
    color = _mix(np.array(PALETTE['lake']) * 0.9, np.array(PALETTE['lake']) * 1.15, value_noise(size, size, 18, seed + 5))
    greens = _mix(np.array(PALETTE['leaf']), np.array(PALETTE['mint']), 0.5 + 0.5 * np.sin(u * 9 + v * 5))
    color = _mix(color, greens, np.clip((coast - 0.42) * 5.0, 0, 1))
    return color


PAINTERS = {
    'grass': paint_grass,
    'rock': paint_rock,
    'stone': paint_stone,
    'wood': paint_wood,
    'plaster': paint_plaster,
    'water': paint_water,
    'globe': paint_globe,
}


def paint(kind, size=256, seed=0, **kwargs):
    if kind.startswith('roof_'):
        return paint_roof(size, base=kind, seed=seed)
    return PAINTERS[kind](size, seed=seed, **kwargs)


def srgb_to_linear(color):
    """sRGB display colour -> linear scene colour (Blender float buffers are linear)."""
    c = np.asarray(color, dtype=np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_rgba(color):
    rgb = np.clip(np.asarray(color, dtype=np.float32), 0.0, 1.0)
    rgb = srgb_to_linear(rgb)
    alpha = np.ones(rgb.shape[:2] + (1,), dtype=np.float32)
    return np.concatenate([rgb, alpha], axis=2)


# ---------------------------------------------------------------------------
# Island profile: a numeric heightfield used to carve the floating rock tiers.
# ---------------------------------------------------------------------------

ISLAND_TOP = 0.60        # grass plateau height (m)
CRAG_TOP = 0.86          # highest grass knob
ISLAND_BOTTOM = -1.05    # deepest hanging rock


def island_radius(a, seed=0.0, wobble=0.075):
    """Plateau outline radius for angle ``a`` (radians): an irregular blob."""
    return 1.0 * (1.0 + wobble * math.sin(3 * a + seed) + 0.45 * wobble * math.cos(5 * a - seed * 1.7)
                  + 0.25 * wobble * math.sin(8 * a + seed * 0.6))


ISLAND_RIM = 0.42     # plateau edge height: rock cliff starts here
GRASS_DOME = 0.20     # plateau crown height above the rim


def island_top(x, y, seed=0.0):
    """Grass surface height: a soft dome with rolling bumps and one raised crag."""
    a = math.atan2(y, x)
    r = math.hypot(x, y) / island_radius(a, seed)
    dome = GRASS_DOME * (1.0 - min(1.0, r) ** 1.7)
    roll = 0.022 * math.sin(3.1 * x + seed) + 0.022 * math.cos(2.7 * y - seed)
    crag_x = 0.55 * math.cos(seed * 2.3)
    crag_y = 0.55 * math.sin(seed * 2.3)
    crag = 0.10 * math.exp(-((x - crag_x) ** 2 + (y - crag_y) ** 2) / 0.09)
    return ISLAND_RIM + dome + roll * min(1.0, max(0.0, r * 1.4)) + crag * (1.0 - min(1.0, r * 1.2))


def island_shelf(z):
    """Rock cliff radius multiplier by height: flared collar, strata, tapering tip."""
    z = min(ISLAND_RIM, max(ISLAND_BOTTOM, z))
    # Hand-placed profile: (z, radius multiplier) from the rim down.
    keys = [
        (ISLAND_RIM, 1.0), (0.36, 1.06), (0.30, 1.08), (0.26, 1.02),
        (0.16, 1.04), (0.10, 0.97), (0.02, 0.99), (-0.10, 0.90),
        (-0.20, 0.93), (-0.34, 0.80), (-0.46, 0.82), (-0.60, 0.66),
        (-0.74, 0.52), (-0.88, 0.34), (-0.98, 0.16), (ISLAND_BOTTOM, 0.02),
    ]
    for (z0, r0), (z1, r1) in zip(keys, keys[1:]):
        if z1 <= z <= z0:
            t = (z0 - z) / max(1e-6, z0 - z1)
            t = t * t * (3 - 2 * t)
            return r0 + (r1 - r0) * t
    return keys[-1][1]


# ---------------------------------------------------------------------------
# Blender-side builders.  bpy / modelkit are imported here so the painters
# above stay importable without Blender.
# ---------------------------------------------------------------------------

import bpy  # noqa: E402

SKILL_SCRIPTS = '/Users/vincentruan/.claude/skills/blender-modeler/scripts'
import sys  # noqa: E402

if SKILL_SCRIPTS not in sys.path:
    sys.path.insert(0, SKILL_SCRIPTS)
import modelkit as mk  # noqa: E402

_IMAGES = {}
_MATERIALS = {}


def image(name, kind, size=256, seed=0, **kwargs):
    """Create (once) a packed RGBA image painted by ``paint``."""
    if name in _IMAGES:
        return _IMAGES[name]
    buf = to_rgba(paint(kind, size=size, seed=seed, **kwargs))
    img = bpy.data.images.new(name, width=size, height=size, alpha=True)
    img.pixels.foreach_set(buf.ravel())
    img.pack()
    _IMAGES[name] = img
    return img


def textured_material(name, kind, size=256, seed=0, roughness=0.62,
                      metallic=0.0, emission=0.0, tint=None, **paint_kwargs):
    """Principled material whose Base Color is an image texture (glTF-safe)."""
    key = name
    if key in _MATERIALS:
        return _MATERIALS[key]
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = image(f'ku_tex_{name}', kind, size=size, seed=seed, **paint_kwargs)
    tex.interpolation = 'Linear'
    links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    average = np.asarray(tex.image.pixels[:]).reshape(-1, 4)[:, :3].mean(axis=0)
    if tint is not None:
        tint_lin = srgb_to_linear(tint)
        average = np.asarray(tint_lin, dtype=np.float32)
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 0.35
        links.new(tex.outputs['Color'], mix.inputs[6])
        mix.inputs[7].default_value = (*tint_lin, 1.0)
        links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        average = average * np.asarray(tint_lin)
    if emission > 0:
        bsdf.inputs['Emission Color'].default_value = (*average[:3], 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission
    material.diffuse_color = (*[float(c) for c in average[:3]], 1.0)
    _MATERIALS[key] = material
    return material


def emissive_material(name, color, strength=1.2, roughness=0.3):
    """Glowing window / lantern material; exports as a base colour + emissive."""
    if name in _MATERIALS:
        return _MATERIALS[name]
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    lin = srgb_to_linear(color)
    bsdf.inputs['Base Color'].default_value = (*lin, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Emission Color'].default_value = (*lin, 1.0)
    bsdf.inputs['Emission Strength'].default_value = strength
    material.diffuse_color = (*lin, 1.0)
    _MATERIALS[name] = material
    return material


def lathe_mesh(name, profile, segments, cap_bottom=True, cap_top=True, tex_metres=None):
    """Watertight surface of revolution around +Z. ``profile`` is [(r, z), ...]."""
    verts = []
    faces = []
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([len(verts)])
            verts.append((0.0, 0.0, z))
        else:
            ring = []
            for s in range(segments):
                a = math.tau * s / segments
                ring.append(len(verts))
                verts.append((r * math.cos(a), r * math.sin(a), z))
            rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        if len(lower) == 1 and len(upper) == 1:
            continue
        if len(lower) == 1:
            apex = lower[0]
            for s in range(segments):
                faces.append((apex, upper[(s + 1) % segments], upper[s]))
        elif len(upper) == 1:
            apex = upper[0]
            for s in range(segments):
                faces.append((lower[s], lower[(s + 1) % segments], apex))
        else:
            for s in range(segments):
                n = (s + 1) % segments
                faces.append((lower[s], lower[n], upper[n], upper[s]))
    if cap_bottom and len(rings[0]) > 1:
        faces.append(tuple(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 1:
        faces.append(tuple(rings[-1]))
    mesh = bpy.data.meshes.new(f'{name}_mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    mesh.update()
    if tex_metres:
        uv = mesh.uv_layers.new(name='UVMap')
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                uv.data[li].uv = (co.x / tex_metres, co.z / tex_metres)
    return mesh


def heightfield_island_mesh(name, segments=72, seed=0.0, tex_metres=0.26):
    """Floating island: grass plateau with a rock skirt carved into strata.

    One mesh with two material slots -- grass on the plateau above
    ``ISLAND_RIM``, rock below -- so the cliff, ledges and hanging tip all read
    at sprite resolution and every plant sits on ``island_top``.
    """
    verts = []
    faces = []
    face_mat = []
    rings = 14
    # Grass dome: concentric rings from the crown out to the rim.
    centre = len(verts)
    verts.append((0.0, 0.0, island_top(0.0, 0.0, seed)))
    rim_start = None
    prev_ring = None
    for ring in range(1, rings + 1):
        frac = (ring / rings) ** 0.85
        start = len(verts)
        for s in range(segments):
            a = math.tau * s / segments
            r = frac * island_radius(a, seed)
            x, y = r * math.cos(a), r * math.sin(a)
            verts.append((x, y, island_top(x, y, seed)))
        if ring == 1:
            for s in range(segments):
                faces.append((centre, start + s, start + (s + 1) % segments))
        else:
            prev = prev_ring
            for s in range(segments):
                n = (s + 1) % segments
                faces.append((prev + s, prev + n, start + n, start + s))
        face_mat.extend([0] * segments)
        prev_ring = start
        rim_start = start
    # Rock skirt: rings following the shelf profile below the rim.
    levels = [ISLAND_RIM - (k / 15.0) ** 1.0 * (ISLAND_RIM - ISLAND_BOTTOM) for k in range(0, 16)]
    prev = rim_start
    for k, z in enumerate(levels):
        mult = island_shelf(z)
        start = len(verts)
        for s in range(segments):
            a = math.tau * s / segments
            wob = 1.0 + 0.045 * math.sin(5 * a + z * 9.0 + seed) + 0.03 * math.cos(3 * a - z * 6.0)
            r = island_radius(a, seed) * mult * wob
            verts.append((r * math.cos(a), r * math.sin(a), z))
        if k == 0:
            continue
        for s in range(segments):
            n = (s + 1) % segments
            faces.append((prev + s, prev + n, start + n, start + s))
        face_mat.extend([1] * segments)
        prev = start
    tip = len(verts)
    verts.append((0.0, 0.0, ISLAND_BOTTOM - 0.10))
    for s in range(segments):
        faces.append((prev + s, prev + (s + 1) % segments, tip))
    face_mat.extend([1] * segments)

    # The rings above are authored clockwise from +Z; flip every face so the
    # closed island has positive volume and outward normals for glTF lighting.
    faces = [tuple(reversed(face)) for face in faces]
    mesh = bpy.data.meshes.new(f'{name}_mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    mesh.update()
    for poly, mat_index in zip(mesh.polygons, face_mat):
        poly.material_index = mat_index
        poly.use_smooth = True
    uv = mesh.uv_layers.new(name='UVMap')
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            uv.data[li].uv = (co.x / tex_metres, co.z / tex_metres)
    return mesh


# ---------------------------------------------------------------------------
# Kit: named-part accumulation + export (unchanged naming contract)
# ---------------------------------------------------------------------------

BEVEL = 0.012


class Kit:
    """Collects named parts into one collection and exports them as one GLB."""

    def __init__(self, name):
        self.name = name
        self.collection = mk.collection(name)
        self.export_objects = []
        self._rng = random.Random(7)

    # -- internals ---------------------------------------------------------
    def _adopt(self, obj, material, bevel, smooth, subdiv=0):
        if subdiv:
            mod = obj.modifiers.new('Subdivision', 'SUBSURF')
            mod.levels = subdiv
            mod.render_levels = subdiv
        if bevel:
            mk.finish(obj, bevel=bevel, segments=3, angle=26)
        elif smooth:
            mk.shade_smooth(obj)
        if material is not None:
            obj.data.materials.append(material)
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        self.collection.objects.link(obj)
        self.export_objects.append(obj)
        return obj

    # -- primitives --------------------------------------------------------
    @staticmethod
    def _fit_uv(obj, size, texture_metres):
        """Proportional box UVs so tiled textures keep one physical scale."""
        if not texture_metres:
            return
        mesh = obj.data
        uv = mesh.uv_layers.active or mesh.uv_layers.new(name='UVMap')
        for poly in mesh.polygons:
            n = poly.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for li in poly.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                if az >= ax and az >= ay:
                    u, v = co.x / size[0] + 0.5, co.y / size[1] + 0.5
                    span = (size[0], size[1])
                elif ay >= ax:
                    u, v = co.x / size[0] + 0.5, co.z / size[2] + 0.5
                    span = (size[0], size[2])
                else:
                    u, v = co.y / size[1] + 0.5, co.z / size[2] + 0.5
                    span = (size[1], size[2])
                uv.data[li].uv = (u * span[0] / texture_metres, v * span[1] / texture_metres)

    def box(self, name, size, loc, material, rot=(0, 0, 0), bevel=BEVEL, scale=None,
            tex_metres=None):
        obj = mk.box(name, size, loc, rot)
        self._fit_uv(obj, size, tex_metres)
        if scale:
            obj.scale = scale
        return self._adopt(obj, material, bevel, False)

    def cyl(self, name, radius, depth, loc, material, radius_top=None,
            seg=24, rot=(0, 0, 0), bevel=BEVEL * 0.7, scale=None, tex_metres=None):
        obj = mk.cylinder(name, radius, depth, loc, rot, seg, radius_top=radius_top)
        if tex_metres:
            mesh = obj.data
            uv = mesh.uv_layers.active or mesh.uv_layers.new(name='UVMap')
            for poly in mesh.polygons:
                for li in poly.loop_indices:
                    co = mesh.vertices[mesh.loops[li].vertex_index].co
                    uv.data[li].uv = (co.x / tex_metres, co.z / tex_metres)
        if scale:
            obj.scale = scale
        return self._adopt(obj, material, bevel, False)

    def sphere(self, name, radius, loc, material, seg=24, scale=None, rot=(0, 0, 0)):
        obj = mk.sphere(name, radius, loc, rot, segments=seg, rings=max(8, seg // 2))
        if scale:
            obj.scale = scale
        return self._adopt(obj, material, 0, True)

    def lathe(self, name, profile, loc, material, seg=32, rot=(0, 0, 0), bevel=0.006, subdiv=0, tex_metres=None):
        mesh = lathe_mesh(name, profile, seg, tex_metres=tex_metres)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = loc
        obj.rotation_euler = rot
        return self._adopt(obj, material, bevel, False, subdiv=subdiv)

    def extrude(self, name, points, depth, loc, material, rot=(0, 0, 0), bevel=BEVEL * 0.5):
        obj = mk.extrude_profile(name, points, depth, loc, rot)
        return self._adopt(obj, material, bevel, False)

    def tube(self, name, points, radius, material):
        obj = mk.tube(name, points, radius, coll=None)
        return self._adopt(obj, material, 0, True)

    def blob(self, name, loc, scale, material, seed=0, subdiv=2, rot=(0, 0, 0)):
        """Lumpy organic mass (foliage clumps, blossoms, shrubs)."""
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=loc)
        obj = bpy.context.object
        obj.name = name
        rng = random.Random(seed)
        for v in obj.data.vertices:
            jitter = 1.0 + (rng.random() - 0.5) * 0.22
            v.co *= jitter
        obj.scale = scale
        obj.rotation_euler = rot
        return self._adopt(obj, material, 0, True)

    def mesh_obj(self, name, mesh, loc, material, bevel=0.0, smooth=True):
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = loc
        if isinstance(material, (list, tuple)):
            for mat in material:
                obj.data.materials.append(mat)
            material = None
        return self._adopt(obj, material, bevel, smooth)

    # -- export ------------------------------------------------------------
    def export(self, filename, path_dir):
        import os
        for obj in bpy.context.scene.objects:
            obj.select_set(False)
        for obj in self.export_objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = self.export_objects[0]
        path = os.path.join(path_dir, filename)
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
