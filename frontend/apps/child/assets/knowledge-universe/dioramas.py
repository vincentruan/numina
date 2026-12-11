"""Illustrated miniature diorama builders for the knowledge universe.

Each ``build_*`` function composes one floating island (or, for the
close-ups, one landmark on top of the shared tiered island) out of the
primitive helpers in ``artkit`` and the shared detail recipes below
(grass tufts, flower beds, shrubs, pines, boulders, pebble paths, walls,
windows, doors, buildings, plaques, glyphs).

All coordinates are metres, Z up. Island grass surface sits near z = 0.6.
Every sub-part is named ``<Prefix>_<Part>`` so the sprite renderer can group
objects by prefix.
"""
import math
import random

import bpy

import artkit
from artkit import emissive_material, textured_material

P = artkit.PALETTE
_GROUND_SEED = 0.0


# ---------------------------------------------------------------------------
# Material library (built once per Blender run)
# ---------------------------------------------------------------------------

def materials():
    return {
        'grass': textured_material('ku_grass_tex', 'grass', 256, 1, roughness=0.86),
        'rock': textured_material('ku_rock_tex', 'rock', 256, 3, roughness=0.9),
        'stone': textured_material('ku_stone_tex', 'stone', 256, 5, roughness=0.8),
        'wood': textured_material('ku_wood_tex', 'wood', 128, 7, roughness=0.75),
        'plaster': textured_material('ku_plaster_tex', 'plaster', 128, 9, roughness=0.82),
        'water': textured_material('ku_water_tex', 'water', 128, 11, roughness=0.18),
        'globe': textured_material('ku_globe_tex', 'globe', 256, 13, roughness=0.32),
        'roof_red': textured_material('ku_roof_red_tex', 'roof_red', 128, 15, roughness=0.6),
        'roof_teal': textured_material('ku_roof_teal_tex', 'roof_teal', 128, 17, roughness=0.55),
        'roof_violet': textured_material('ku_roof_violet_tex', 'roof_violet', 128, 19, roughness=0.6),
        'glass': emissive_material('ku_window_glow', (1.0, 0.80, 0.42), 1.6),
        'lantern': emissive_material('ku_lantern_glow', (1.0, 0.72, 0.30), 2.2),
        'paper': textured_material('ku_paper_tex', 'plaster', 64, 21, roughness=0.7, base='paper'),
        'cream': textured_material('ku_cream_tex', 'plaster', 64, 23, roughness=0.72, base='cream'),
        'bark': textured_material('ku_bark_tex', 'wood', 64, 25, roughness=0.85, tint=(0.62, 0.5, 0.42)),
        'blossom': textured_material('ku_blossom_tex', 'plaster', 64, 27, roughness=0.7, base='blossom'),
        'shrub': textured_material('ku_shrub_tex', 'grass', 64, 29, roughness=0.8, tint=(0.9, 1.1, 0.75)),
    }


def flat(name, color, roughness=0.6, metallic=0.0, emission=0.0):
    """Untextured tinted material for small props (still exports a base colour)."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    lin = artkit.srgb_to_linear(color)
    bsdf.inputs['Base Color'].default_value = (*lin, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission > 0:
        bsdf.inputs['Emission Color'].default_value = (*lin, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission
    mat.diffuse_color = (*lin, 1.0)
    return mat


class Pal:
    """Shortcut accessors for the shared material library."""

    def __init__(self):
        self.m = materials()
        self._flat = {}

    def __getitem__(self, key):
        return self.m[key]

    def f(self, key, roughness=0.6, metallic=0.0, emission=0.0):
        cache_key = (key, roughness, metallic, emission)
        if cache_key not in self._flat:
            self._flat[cache_key] = flat(
                f'ku_{key}_{int(roughness * 100)}_{int(metallic * 100)}_{int(emission * 10)}',
                P[key], roughness, metallic, emission)
        return self._flat[cache_key]


# ---------------------------------------------------------------------------
# Shared detail recipes
# ---------------------------------------------------------------------------

def position_on_island(x, y, seed=0.0):
    """Grass surface height for the island currently being authored.

    Callers historically pass a per-detail random ``seed`` (often ``seed + 4``)
    while the island mesh itself was built with the base seed. Using those
    derived seeds here put grass/flowers/buildings on a different heightfield
    and produced large false floating gaps. The active island seed is set once
    by ``build_assets._island_body`` / ``build_sky_island``; the argument is
    kept for call-site compatibility and ignored.
    """
    return artkit.island_top(x, y, _GROUND_SEED)


def set_island_seed(seed):
    """Select the heightfield seed shared by the island body and its details."""
    global _GROUND_SEED
    _GROUND_SEED = float(seed)


def grass_tufts(kit, pal, prefix, seed, count=18, radius=0.93, avoid=(), scale=1.0):
    """Short clumped blades along the plateau rim and in the open grass."""
    rng = random.Random(seed)
    material = pal['shrub']
    for i in range(count):
        while True:
            a = rng.uniform(0, math.tau)
            r = radius * math.sqrt(rng.uniform(0.05, 0.95))
            x = r * math.cos(a)
            y = r * math.sin(a)
            if all(math.hypot(x - ax, y - ay) > ar for ax, ay, ar in avoid):
                break
        z = position_on_island(x, y, seed)
        # Blades are decorative; a single buried root sphere is the measured
        # contact with the island. Seed jitter can lift other blobs by ~3 cm,
        # so give the root a deep, flat-footed profile instead of a tiny ball.
        kit.blob(f'{prefix}_GrassTuftBase_{i}', (x, y, z - 0.030 * scale),
                 (0.075 * scale, 0.075 * scale, 0.055 * scale), material,
                 seed=1, subdiv=1)
        h = rng.uniform(0.04, 0.075) * scale
        for blade in range(3):
            angle = rng.uniform(0, math.tau)
            bx = x + math.cos(angle) * 0.012
            by = y + math.sin(angle) * 0.012
            kit.cyl(f'{prefix}_GrassTuft_{i}_{blade}', 0.008 * scale, h,
                    (bx, by, z + h * 0.25), material, radius_top=0.001, seg=6, bevel=0,
                    rot=(rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0))


def flower_bed(kit, pal, prefix, seed, centre, radius=0.16, count=9, scale=1.0):
    """Leafy mound with stems and coloured blossoms."""
    rng = random.Random(seed)
    cx, cy = centre
    z = position_on_island(cx, cy, seed)
    kit.blob(f'{prefix}_FlowerBedMound', (cx, cy, z - 0.045 * scale),
             (radius * 1.6, radius * 1.4, 0.16 * scale), pal['shrub'], seed=2, subdiv=1)
    for i in range(count):
        a = rng.uniform(0, math.tau)
        r = radius * math.sqrt(rng.uniform(0.1, 1.0))
        x = cx + math.cos(a) * r
        y = cy + math.sin(a) * r
        base = position_on_island(x, y, seed)
        h = rng.uniform(0.10, 0.17) * scale
        kit.cyl(f'{prefix}_FlowerStem_{i}', 0.004 * scale, h, (x, y, base + h / 2),
                pal['shrub'], seg=5, bevel=0)
        color = artkit.FLOWER_COLORS[i % len(artkit.FLOWER_COLORS)]
        kit.sphere(f'{prefix}_FlowerHead_{i}', rng.uniform(0.018, 0.026) * scale,
                   (x, y, base + h), pal.f(color, 0.55), seg=10,
                   scale=(1.0, 1.0, 0.75))
        kit.sphere(f'{prefix}_FlowerCore_{i}', 0.008 * scale, (x, y, base + h + 0.008),
                   pal.f('gold', 0.5), seg=6)


def shrubs(kit, pal, prefix, seed, spots, scale=1.0):
    """Round clipped bushes made of overlapping blobs."""
    rng = random.Random(seed)
    for i, (x, y, size) in enumerate(spots):
        z = position_on_island(x, y, seed)
        for j in range(3):
            k = size * scale * rng.uniform(0.6, 1.0)
            kit.blob(f'{prefix}_Shrub_{i}_{j}',
                     (x + rng.uniform(-0.5, 0.5) * size * 0.7,
                      y + rng.uniform(-0.5, 0.5) * size * 0.7,
                      z + k * 0.55), (k, k, k * 0.8), pal['shrub'], seed=seed + i * 7 + j)


def pine_tree(kit, pal, prefix, x, y, scale=1.0, seed=0.0, tiers=3):
    z = position_on_island(x, y, seed)
    kit.cyl(f'{prefix}_PineTrunk', 0.022 * scale, 0.16 * scale, (x, y, z + 0.06 * scale),
            pal['bark'], radius_top=0.014 * scale, seg=10)
    for t in range(tiers):
        r = (0.13 - t * 0.032) * scale
        h = (0.17 - t * 0.02) * scale
        kit.cyl(f'{prefix}_PineTier_{t}', r, h, (x, y, z + 0.12 * scale + t * 0.10 * scale),
                pal.f('pine', 0.8), radius_top=0.004, seg=12)
    kit.sphere(f'{prefix}_PineTip', 0.02 * scale, (x, y, z + 0.12 * scale + tiers * 0.10 * scale),
               pal.f('pine', 0.8), seg=8)


def broadleaf_tree(kit, pal, prefix, x, y, scale=1.0, seed=0.0, color='leaf', blossom=False):
    rng = random.Random(int(x * 1000 + y * 100) & 0xFFFF)
    z = position_on_island(x, y, seed)
    kit.cyl(f'{prefix}_TreeTrunk', 0.028 * scale, 0.20 * scale, (x, y, z + 0.09 * scale),
            pal['bark'], radius_top=0.018 * scale, seg=10)
    for b in range(2):
        a = rng.uniform(0, math.tau)
        kit.cyl(f'{prefix}_TreeBranch_{b}', 0.010 * scale, 0.12 * scale,
                (x + math.cos(a) * 0.03 * scale, y + math.sin(a) * 0.03 * scale, z + 0.20 * scale),
                pal['bark'], radius_top=0.004, seg=6, rot=(math.sin(a) * 0.5, math.cos(a) * 0.5, 0))
    crown = pal['blossom'] if blossom else pal.f(color, 0.75)
    for c in range(5):
        a = math.tau * c / 5 + rng.uniform(-0.3, 0.3)
        r = 0.07 * scale if c else 0.0
        s = (0.10 if c else 0.13) * scale
        kit.blob(f'{prefix}_TreeCrown_{c}',
                 (x + math.cos(a) * r, y + math.sin(a) * r, z + (0.24 if c else 0.28) * scale),
                 (s, s, s * 0.85), crown, seed=c * 31 + int(seed * 10))
    if blossom:
        for c in range(7):
            a = math.tau * c / 7
            kit.sphere(f'{prefix}_Petal_{c}', 0.022 * scale,
                       (x + math.cos(a) * 0.10 * scale, y + math.sin(a) * 0.10 * scale, z + 0.26 * scale),
                       pal.f('blossom', 0.5), seg=8)


def boulders(kit, pal, prefix, seed, spots, scale=1.0):
    rng = random.Random(seed + 3)
    for i, (x, y, s) in enumerate(spots):
        z = position_on_island(x, y, seed)
        kit.blob(f'{prefix}_Boulder_{i}', (x, y, z + s * 0.10 * scale),
                 (s * scale, s * 0.85 * scale, s * 0.6 * scale), pal['rock'],
                 seed=seed + i * 13, subdiv=1,
                 rot=(0, 0, rng.uniform(0, math.tau)))


def pebble_path(kit, pal, prefix, seed, points, width=0.07):
    """Winding pebble path following a list of (x, y) waypoints."""
    rng = random.Random(seed + 5)
    index = 0
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        length = math.hypot(x1 - x0, y1 - y0)
        steps = max(1, int(length / (width * 0.85)))
        for s in range(steps):
            t = s / steps
            x = x0 + (x1 - x0) * t + rng.uniform(-0.012, 0.012)
            y = y0 + (y1 - y0) * t + rng.uniform(-0.012, 0.012)
            z = position_on_island(x, y, seed)
            r = width * rng.uniform(0.34, 0.52)
            kit.cyl(f'{prefix}_Pebble_{index}', r, 0.030, (x, y, z - 0.002),
                    pal['stone'], seg=9, radius_top=r * 0.9, rot=(rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), 0))
            index += 1


def fence(kit, pal, prefix, seed, start, end, posts=6, height=0.11):
    x0, y0 = start
    x1, y1 = end
    for i in range(posts):
        t = i / (posts - 1)
        x = x0 + (x1 - x0) * t
        y = y0 + (y1 - y0) * t
        z = position_on_island(x, y, seed)
        kit.box(f'{prefix}_FencePost_{i}', (0.022, 0.022, height), (x, y, z + height / 2 - 0.01),
                pal['wood'], bevel=0.004)
    angle = math.atan2(y1 - y0, x1 - x0)
    length = math.hypot(x1 - x0, y1 - y0)
    for level, hz in enumerate((0.045, 0.085)):
        mx = (x0 + x1) / 2
        my = (y0 + y1) / 2
        z = position_on_island(mx, my, seed)
        kit.box(f'{prefix}_FenceRail_{level}', (length, 0.010, 0.014), (mx, my, z + hz),
                pal['wood'], rot=(0, 0, angle), bevel=0.003)


def wall_run(kit, pal, prefix, seed, start, end, height=0.13, thickness=0.05, stones=8):
    """Low weathered stone wall with a slightly irregular cap line."""
    rng = random.Random(seed + 11)
    for i in range(stones):
        t = (i + 0.5) / stones
        x = start[0] + (end[0] - start[0]) * t
        y = start[1] + (end[1] - start[1]) * t
        z = position_on_island(x, y, seed)
        h = height * rng.uniform(0.82, 1.05)
        kit.box(f'{prefix}_WallStone_{i}', (thickness * rng.uniform(1.6, 2.0), thickness, h),
                (x, y, z + h / 2 - 0.01), pal['stone'],
                rot=(0, 0, math.atan2(end[1] - start[1], end[0] - start[0]) + rng.uniform(-0.05, 0.05)),
                bevel=0.012)


def window(kit, pal, prefix, centre, size=(0.09, 0.11), facing='front', glow=True, panes=True):
    """Recessed lit window: frame, glass, mullions, sill and lintel."""
    cx, cy, cz = centre
    w, h = size
    frame = pal['cream'] if not panes else pal['wood']
    sign = -1 if facing == 'front' else 1
    mat_glass = pal['glass'] if glow else pal.f('sky', 0.2)
    kit.box(f'{prefix}_WinFrame', (w + 0.024, 0.016, h + 0.024), (cx, cy, cz), frame, bevel=0.004)
    kit.box(f'{prefix}_WinGlass', (w, 0.02, h), (cx, cy + sign * 0.004, cz), mat_glass, bevel=0.002)
    if panes:
        kit.box(f'{prefix}_WinMullionV', (0.010, 0.024, h), (cx, cy + sign * 0.008, cz), frame, bevel=0.002)
        kit.box(f'{prefix}_WinMullionH', (w, 0.024, 0.010), (cx, cy + sign * 0.008, cz), frame, bevel=0.002)
    kit.box(f'{prefix}_WinSill', (w + 0.05, 0.035, 0.016), (cx, cy + sign * 0.008, cz - h / 2 - 0.014),
            pal['stone'], bevel=0.004)
    kit.box(f'{prefix}_WinLintel', (w + 0.036, 0.026, 0.014), (cx, cy + sign * 0.004, cz + h / 2 + 0.016),
            pal['stone'], bevel=0.004)


def door(kit, pal, prefix, centre, size=(0.10, 0.16), facing='front'):
    cx, cy, cz = centre
    w, h = size
    sign = -1 if facing == 'front' else 1
    kit.box(f'{prefix}_DoorFrame', (w + 0.03, 0.02, h + 0.02), (cx, cy, cz + 0.005), pal['cream'], bevel=0.005)
    kit.box(f'{prefix}_DoorLeaf', (w, 0.022, h), (cx, cy + sign * 0.006, cz), pal['wood'], bevel=0.004)
    for k in range(3):
        kit.box(f'{prefix}_DoorPlank_{k}', (0.006, 0.006, h * 0.86),
                (cx - w * 0.28 + k * w * 0.28, cy + sign * 0.018, cz), pal['bark'], bevel=0.001)
    kit.sphere(f'{prefix}_DoorKnob', 0.008, (cx + w * 0.3, cy + sign * 0.022, cz), pal.f('gold', 0.3, 0.6), seg=8)
    kit.box(f'{prefix}_DoorStep', (w + 0.05, 0.05, 0.018), (cx, cy + sign * 0.035, cz - h / 2 - 0.005),
            pal['stone'], bevel=0.005)
    kit.box(f'{prefix}_DoorLamp', (0.026, 0.026, 0.03), (cx + w * 0.85, cy + sign * 0.02, cz + h * 0.42),
            pal['lantern'], bevel=0.004)


def house(kit, pal, prefix, x, y, seed, w=0.34, d=0.26, h=0.20, roof='roof_red', roof_h=0.15,
          ridge_along='x', scale=1.0, door_side='front'):
    """Gable-roofed house with chimney, windows, door, foundation and eaves."""
    z = position_on_island(x, y, seed)
    base = z + h / 2
    kit.box(f'{prefix}_Foundation', (w + 0.05, d + 0.05, 0.045), (x, y, z + 0.01), pal['stone'], bevel=0.008)
    kit.box(f'{prefix}_Walls', (w, d, h), (x, y, base), pal['plaster'], bevel=0.008)
    # Timber frame accents on the front face.
    for k in (-1, 1):
        kit.box(f'{prefix}_CornerBeam_{k}', (0.018, 0.012, h), (x + k * w * 0.5, y - d / 2 - 0.004, base),
                pal['wood'], bevel=0.002)
    kit.box(f'{prefix}_BeltBeam', (w, 0.012, 0.016), (x, y - d / 2 - 0.004, z + h * 0.66),
            pal['wood'], bevel=0.002)
    # Gable roof: two slabs meeting at a ridge, plus triangular gable infill.
    if ridge_along == 'x':
        span, run = w + 0.08, d / 2 + 0.05
    else:
        span, run = d + 0.08, w / 2 + 0.05
    slope = math.atan2(roof_h, run)
    slab_len = math.hypot(run, roof_h)
    for sign in (-1, 1):
        if ridge_along == 'x':
            loc = (x, y + sign * run / 2, z + h + roof_h / 2)
            size = (span, slab_len + 0.08, 0.028)
            rot = (sign * slope, 0, 0)
        else:
            loc = (x + sign * run / 2, y, z + h + roof_h / 2)
            size = (slab_len + 0.08, span, 0.028)
            rot = (0, -sign * slope, 0)
        kit.box(f'{prefix}_Roof_{"R" if sign > 0 else "L"}', size, loc, pal[roof], rot=rot, bevel=0.008)
    # Gable triangles.
    tri = [(-run, 0), (run, 0), (0, roof_h)]
    if ridge_along == 'x':
        kit.extrude(f'{prefix}_GableFront', tri, d * 0.5, (x, y - d * 0.25, z + h), pal['plaster'], rot=(90, 0, 0))
    else:
        kit.extrude(f'{prefix}_GableSide', tri, w * 0.5, (x - w * 0.25, y, z + h), pal['plaster'], rot=(90, 0, 90))
    # Eaves board and ridge cap.
    if ridge_along == 'x':
        for sign in (-1, 1):
            kit.box(f'{prefix}_Eaves_{sign}', (span, 0.012, 0.03), (x, y + sign * (run - 0.02), z + h + 0.004),
                    pal['wood'], bevel=0.003)
        kit.box(f'{prefix}_Ridge', (span + 0.02, 0.03, 0.026), (x, y, z + h + roof_h + 0.008), pal[roof], bevel=0.006)
    # Windows + door on the front face.
    front_y = y - d / 2 - 0.006
    if door_side == 'front':
        door(kit, pal, caption(prefix, 'Door'), (x, front_y, z + 0.085), (0.09, 0.17), 'front')
        for k in (-1, 1):
            window(kit, pal, caption(prefix, f'Win{k}'), (x + k * w * 0.3, front_y, z + h * 0.66),
                   (0.07, 0.09), 'front')
    else:
        for k in (-1, 0, 1):
            window(kit, pal, caption(prefix, f'Win{k}'), (x + k * w * 0.29, front_y, z + h * 0.62),
                   (0.065, 0.085), 'front')
    # Chimney.
    chx = x + w * 0.3
    kit.box(f'{prefix}_Chimney', (0.05, 0.05, roof_h * 0.9), (chx, y + d * 0.12, z + h + roof_h * 0.75),
            pal['stone'], bevel=0.005)
    kit.box(f'{prefix}_ChimneyCap', (0.062, 0.062, 0.014), (chx, y + d * 0.12, z + h + roof_h * 1.22),
            pal['stone'], bevel=0.004)
    # Doorstep lantern by the door.
    return z


def caption(prefix, part):
    return f'{prefix}_{part}'


def plaque(kit, pal, prefix, x, y, seed, text, width=0.34, height=0.22, tilt=-12.0, stand=True):
    """Cream stone slab with raised glyphs; used for 1/2, 0.1, 123, ABC, %."""
    z = position_on_island(x, y, seed)
    kit.box(f'{prefix}_Plaque', (width, 0.055, height), (x, y - 0.02, z + height / 2 + 0.03),
            pal['cream'], rot=(math.radians(tilt), 0, 0), bevel=0.016)
    kit.box(f'{prefix}_PlaqueInset', (width * 0.86, 0.02, height * 0.86), (x, y - 0.045, z + height / 2 + 0.03),
            pal['paper'], rot=(math.radians(tilt), 0, 0), bevel=0.008)
    if stand:
        kit.box(f'{prefix}_PlaqueStand', (width * 0.7, 0.05, 0.035), (x, y + 0.02, z + 0.018),
                pal['stone'], bevel=0.008)
    draw_glyphs(kit, pal, f'{prefix}_Glyph', text, x, y - 0.062, z + height / 2 + 0.03,
                size=height * 0.62, depth=0.022, tilt=tilt)


# --- 3D glyphs -------------------------------------------------------------
# Glyphs live in a local plane (u right, v up) and are extruded along -Y by
# ``depth``. ``place(u, v)`` maps to world coordinates on the tilted plaque.
_GLYPH_STROKES = {
    '0': [[(0.5, 0.0), (0.86, 0.0), (1.0, 0.18), (1.0, 0.82), (0.86, 1.0), (0.5, 1.0),
           (0.14, 1.0), (0.0, 0.82), (0.0, 0.18), (0.14, 0.0), (0.5, 0.0)]],
    '1': [[(0.28, 0.8), (0.5, 1.0), (0.5, 0.0), (0.24, 0.0), (0.76, 0.0)]],
    '2': [[(0.0, 0.8), (0.2, 1.0), (0.8, 1.0), (1.0, 0.8), (1.0, 0.6), (0.0, 0.12), (0.0, 0.0), (1.0, 0.0)]],
    '3': [[(0.0, 1.0), (1.0, 1.0), (0.5, 0.58), (1.0, 0.34), (1.0, 0.12), (0.84, 0.0), (0.0, 0.0)]],
    '4': [[(0.78, 0.0), (0.78, 1.0), (0.0, 0.34), (1.0, 0.34)]],
    '5': [[(1.0, 1.0), (0.0, 1.0), (0.0, 0.58), (0.8, 0.58), (1.0, 0.4), (1.0, 0.18), (0.82, 0.0), (0.0, 0.0)]],
    '6': [[(0.86, 1.0), (0.2, 1.0), (0.0, 0.8), (0.0, 0.2), (0.16, 0.0), (0.84, 0.0), (1.0, 0.18),
           (1.0, 0.4), (0.84, 0.56), (0.0, 0.56)]],
    '7': [[(0.0, 1.0), (1.0, 1.0), (0.38, 0.0)]],
    '8': [[(0.5, 0.56), (0.16, 0.56), (0.0, 0.72), (0.0, 0.84), (0.16, 1.0), (0.84, 1.0), (1.0, 0.84),
           (1.0, 0.72), (0.84, 0.56), (0.16, 0.56), (0.0, 0.4), (0.0, 0.16), (0.16, 0.0), (0.84, 0.0),
           (1.0, 0.16), (1.0, 0.4), (0.84, 0.56)]],
    '9': [[(0.16, 0.0), (0.82, 0.0), (1.0, 0.18), (1.0, 0.8), (0.82, 1.0), (0.16, 1.0), (0.0, 0.82),
           (0.0, 0.6), (0.16, 0.44), (1.0, 0.44)]],
    'A': [[(0.0, 0.0), (0.5, 1.0), (1.0, 0.0)], [(0.22, 0.36), (0.78, 0.36)]],
    'B': [[(0.0, 0.0), (0.0, 1.0), (0.72, 1.0), (0.9, 0.86), (0.9, 0.66), (0.7, 0.54), (0.0, 0.54)],
          [(0.7, 0.54), (0.96, 0.38), (0.96, 0.14), (0.8, 0.0), (0.0, 0.0)]],
    'C': [[(1.0, 0.0), (0.16, 0.0), (0.0, 0.18), (0.0, 0.82), (0.16, 1.0), (1.0, 1.0)]],
    'Bc': [[(-0.1, -0.1), (0.5, 1.0), (1.1, -0.1)], [(0.1, 0.36), (0.9, 0.36)]],
    'half': [[(-0.5, 0.92), (0.5, 0.92)]],
    'dot': [[(0.42, -0.1), (0.58, -0.1), (0.58, -0.24), (0.42, -0.24), (0.42, -0.1)]],
    ',': [[(0.46, -0.08), (0.40, -0.30)], [(0.40, -0.30), (0.30, -0.38)]],
}


def draw_glyphs(kit, pal, prefix, text, x, y, z, size=0.10, depth=0.02, tilt=0.0,
                color='ink', gap=0.075, thickness=0.085):
    """Extrude the letters/digits of ``text`` as raised 3D shapes on a surface.

    Stroke polylines are approximated by one bevelled bar per segment, placed
    in the surface plane and tilted with it. ``x, y, z`` is the glyph centre;
    the surface faces -Y.
    """
    material = pal.f(color, 0.5)
    tilt_rad = math.radians(tilt)
    # Stroke plane always stays on the front surface; glyph depth grows into
    # the board (-Y is front in this helper) so deeper glyphs never detach.
    y += depth * 0.85
    closing = {'0': True, '6': True, '8': True, '9': True, 'A': True, 'B': True, 'C': True,
               'Bc': False, '2': False, '3': False, '4': False, '5': False}
    n = len(text)
    total = gap * (n - 1)
    for k, ch in enumerate(text):
        strokes = _GLYPH_STROKES.get(ch)
        if not strokes:
            continue
        center_u = -total / 2 + k * gap
        for si, pts in enumerate(strokes):
            poly = list(pts)
            if closing.get(ch):
                poly.append(poly[0])
            for seg, ((u0, v0), (u1, v1)) in enumerate(zip(poly, poly[1:])):
                du, dv = (u1 - u0) * size, (v1 - v0) * size
                length = math.hypot(du, dv)
                if length < 1e-5:
                    continue
                u = (u0 + u1) / 2 + center_u
                v = (v0 + v1) / 2
                kit.box(f'{prefix}_{k}_{si}_{seg}', (length + thickness * size * 0.6, depth, thickness * size),
                        (x + u * size, y, z + v * size), material,
                        rot=(tilt_rad, math.atan2(dv, du), 0), bevel=0.0025)


# ---------------------------------------------------------------------------
# A: eight subject worlds
# ---------------------------------------------------------------------------

def build_subject_chinese(kit, pal, seed=0.4):
    p = 'Subject_chinese'
    # Open book, tilted toward the viewer.
    bx, by = -0.30, 0.05
    z = position_on_island(bx, by, seed)
    bs = 1.45
    kit.box(f'{p}_BookCoverBottom', (0.30 * bs, 0.22 * bs, 0.026), (bx, by, z + 0.016), pal.f('red', 0.6),
            rot=(-14, 0, -8), bevel=0.006)
    for side in (-1, 1):
        kit.box(f'{p}_BookPage_{side}', (0.14 * bs, 0.20 * bs, 0.022), (bx + side * 0.072 * bs, by - 0.002, z + 0.034),
                pal['paper'], rot=(-14, 0, side * -6 - 8), bevel=0.004)
        for line in range(3):
            kit.box(f'{p}_BookLine_{side}_{line}', (0.09 * bs, 0.004, 0.003),
                    (bx + side * 0.075 * bs, by - 0.05 * bs + line * 0.032 * bs, z + 0.048), pal.f('coral', 0.7), bevel=0)
    # Two-tier pagoda with flared eaves.
    px, py = -0.16, 0.42
    pz = position_on_island(px, py, seed)
    ts = 1.40
    def pag_part(name, radius, depth, dz, material, **kw):
        return kit.cyl(f'{p}_Pagoda{name}', radius * ts, depth * ts, (px, py, pz + dz * ts), material, **kw)
    def pag_lathe(name, prof, dz, material, **kw):
        scaled = [(r * ts, z * ts) for r, z in prof]
        return kit.lathe(f'{p}_Pagoda{name}', scaled, (px, py, pz + dz * ts), material, **kw)
    pag_part('Plinth', 0.125, 0.035, 0.016, pal['stone'], seg=8, bevel=0.006)
    pag_lathe('Body', [(0.095, 0.0), (0.095, 0.15), (0.088, 0.155), (0.0, 0.155)], 0.03, pal['wood'], seg=8)
    pag_lathe('EaveLow', [(0.19, 0.0), (0.19, 0.012), (0.13, 0.05), (0.085, 0.075), (0.0, 0.075)], 0.175, pal['roof_red'], seg=8)
    pag_lathe('Storey2', [(0.058, 0.0), (0.058, 0.10), (0.0, 0.10)], 0.245, pal['wood'], seg=8)
    pag_lathe('EaveTop', [(0.14, 0.0), (0.14, 0.01), (0.09, 0.04), (0.05, 0.06), (0.0, 0.06)], 0.345, pal['roof_red'], seg=8)
    pag_part('Finial', 0.012, 0.05, 0.40, pal.f('gold', 0.3, 0.6), radius_top=0.001, seg=8)
    for k in range(4):
        a = math.tau * k / 4 + math.pi / 4
        kit.sphere(f'{p}_PagodaBell_{k}', 0.016 * ts, (px + math.cos(a) * 0.15 * ts, py + math.sin(a) * 0.15 * ts, pz + 0.16 * ts),
                   pal.f('gold', 0.3, 0.6), seg=6)
    # Cherry blossom tree.
    broadleaf_tree(kit, pal, f'{p}_Cherry', 0.30, 0.36, scale=1.25, seed=seed, blossom=True)
    # Lantern posts, flowers, grasses, boulders, path.
    for i, (lx, ly) in enumerate(((-0.05, 0.22), (0.24, -0.10))):
        lz = position_on_island(lx, ly, seed)
        kit.cyl(f'{p}_LanternPost_{i}', 0.008, 0.16, (lx, ly, lz + 0.08), pal['wood'], seg=6)
        kit.sphere(f'{p}_Lantern_{i}', 0.024, (lx, ly, lz + 0.17), pal['lantern'], seg=10, scale=(1, 1, 1.2))
    pebble_path(kit, pal, f'{p}_Path', seed, [(0.0, 0.62), (0.05, 0.40), (-0.06, 0.15), (0.02, -0.15), (0.0, -0.42)])
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.45, 0.05), radius=0.11, count=7)
    flower_bed(kit, pal, f'{p}_Bed2', seed + 2, (-0.48, 0.30), radius=0.09, count=6)
    shrubs(kit, pal, f'{p}_Shrub', seed + 3, [(-0.55, -0.10, 0.07), (0.50, 0.48, 0.06), (-0.02, -0.46, 0.06)])
    boulders(kit, pal, f'{p}_Rock', seed + 4, [(-0.66, 0.22, 0.045), (0.62, -0.25, 0.035), (0.20, 0.62, 0.03)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 5, count=14,
                avoid=[(-0.16, 0.42, 0.22), (0.30, 0.36, 0.24), (-0.30, 0.05, 0.26)])


def build_subject_mathematics(kit, pal, seed=1.1):
    p = 'Subject_mathematics'
    # Central miniature globe on a stepped pedestal.
    gx, gy = 0.0, 0.30
    gz = position_on_island(gx, gy, seed)
    gs = 1.65
    kit.cyl(f'{p}_GlobeStepLow', 0.20 * gs, 0.04 * gs, (gx, gy, gz + 0.018 * gs), pal['stone'], seg=18, radius_top=0.19 * gs)
    kit.cyl(f'{p}_GlobeStepHigh', 0.15 * gs, 0.04 * gs, (gx, gy, gz + 0.055 * gs), pal['cream'], seg=18, radius_top=0.14 * gs)
    kit.sphere(f'{p}_Globe', 0.155 * gs, (gx, gy, gz + 0.20 * gs), pal['globe'], seg=32)
    for k in range(5):
        a = math.tau * k / 5 + 0.4
        kit.blob(f'{p}_GlobeLand_{k}',
                 (gx + math.cos(a) * 0.12 * gs, gy + math.sin(a) * 0.12 * gs * 0.9, gz + 0.20 * gs + math.sin(a * 2) * 0.06 * gs),
                 (0.05 * gs, 0.03 * gs, 0.04 * gs), pal.f('mint', 0.7), seed=k, subdiv=2)
    for k in range(3):
        kit.cyl(f'{p}_GlobeTree_{k}', 0.008 * gs, 0.05 * gs,
                (gx + (-0.05 + k * 0.05) * gs, gy - 0.11 * gs, gz + 0.31 * gs), pal['bark'], seg=6)
        kit.sphere(f'{p}_GlobeTreeTop_{k}', 0.022 * gs, (gx + (-0.05 + k * 0.05) * gs, gy - 0.11 * gs, gz + 0.35 * gs),
                   pal.f('leaf', 0.7), seg=8)
    # Set-square standing upright at the front-left, ruler at the right.
    sx, sy = -0.36, -0.16
    sz = position_on_island(sx, sy, seed)
    ss = 1.55
    def sq_points(points):
        return [(u * ss, v * ss) for u, v in points]
    kit.extrude(f'{p}_SetSquare', sq_points([(-0.13, 0.0), (0.13, 0.0), (0.0, 0.24), (-0.02, 0.18), (0.0, 0.0), (-0.09, 0.0),
                                   (0.0, 0.16), (-0.11, 0.0)]), 0.012 * ss, (sx, sy, sz + 0.005),
                pal.f('lake', 0.35), rot=(72, 0, -14))
    kit.extrude(f'{p}_SetSquareInner', sq_points([(-0.075, 0.02), (0.02, 0.02), (0.0, 0.12)]), 0.016 * ss,
                (sx, sy - 0.005, sz + 0.01), pal['paper'], rot=(72, 0, -14))
    for k in range(6):
        kit.box(f'{p}_SetSquareMark_{k}', (0.004 * ss, 0.008 * ss, 0.012 * ss),
                (sx + (-0.09 + k * 0.03) * ss, sy - 0.012 * ss, sz + (0.012 + k * 0.002) * ss),
                pal.f('ink', 0.6), rot=(72, 0, -14), bevel=0)
    rx, ry = 0.42, -0.06
    rz = position_on_island(rx, ry, seed)
    rsc = 1.50
    kit.box(f'{p}_Ruler', (0.28 * rsc, 0.12 * rsc, 0.012 * rsc), (rx, ry, rz + 0.012 * rsc), pal.f('cream', 0.6), rot=(-22, 0, 24), bevel=0.003)
    for k in range(7):
        kit.box(f'{p}_RulerTick_{k}', (0.003 * rsc, 0.10 * rsc, 0.004 * rsc),
                (rx + (-0.12 + k * 0.04) * rsc, ry, rz + 0.02 * rsc), pal.f('ink', 0.6), rot=(-22, 0, 24), bevel=0)
    kit.box(f'{p}_Cube', (0.15, 0.15, 0.15), (-0.44, 0.30, position_on_island(-0.44, 0.30, seed) + 0.082),
            pal.f('gold', 0.45), rot=(0, 0, 22), bevel=0.012)
    kit.sphere(f'{p}_SphereProp', 0.068, (0.44, 0.42, position_on_island(0.44, 0.42, seed) + 0.068),
               pal.f('coral', 0.45), seg=18)
    kit.cyl(f'{p}_Cone', 0.068, 0.15, (-0.10, -0.42, position_on_island(-0.10, -0.42, seed) + 0.082),
            pal.f('lavender', 0.45), radius_top=0.003, seg=16)
    pebble_path(kit, pal, f'{p}_Path', seed, [(0.0, 0.62), (-0.05, 0.20), (-0.02, -0.25), (0.0, -0.50)], width=0.06)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.55, 0.50), radius=0.08, count=6)
    shrubs(kit, pal, f'{p}_Shrub', seed + 2, [(-0.60, 0.05, 0.07), (0.12, 0.66, 0.06)])
    boulders(kit, pal, f'{p}_Rock', seed + 3, [(0.66, 0.20, 0.035), (-0.30, 0.66, 0.03)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 4, count=13,
                avoid=[(0.0, 0.30, 0.26), (-0.36, -0.16, 0.2), (0.42, -0.06, 0.2)])


def build_subject_english(kit, pal, seed=2.0):
    p = 'Subject_english'
    # Stack of colourful books.
    bx, by = -0.12, 0.16
    bz = position_on_island(bx, by, seed)
    es = 1.50
    for k, (color, w, rot) in enumerate((('red', 0.30, -6), ('lake', 0.28, 5), ('gold', 0.26, -3))):
        kit.box(f'{p}_BookStack_{k}', (w * es, 0.19 * es, 0.032 * es), (bx, by, bz + (0.02 + k * 0.033) * es), pal.f(color, 0.6),
                rot=(0, 0, rot), bevel=0.005)
        kit.box(f'{p}_BookPages_{k}', ((w - 0.03) * es, 0.16 * es, 0.022 * es), (bx + 0.01 * es, by, bz + (0.02 + k * 0.033) * es),
                pal['paper'], rot=(0, 0, rot), bevel=0.003)
    # 3D ABC blocks rising from the stack.
    top = bz + 0.11 * es
    for k, (letter, color) in enumerate((('A', 'coral'), ('B', 'lavender'), ('C', 'mint'))):
        cx = bx + (-0.10 + k * 0.10) * es
        cz = top + (0.05 + (k % 2) * 0.01) * es
        kit.box(f'{p}_Block_{k}', (0.085 * es, 0.085 * es, 0.085 * es), (cx, by - 0.02 * es, cz), pal.f(color, 0.45),
                rot=(0, 0, -6 + k * 6), bevel=0.01)
        draw_glyphs(kit, pal, f'{p}_BlockFace_{k}', letter, cx, by - 0.068 * es, cz - 0.03 * es,
                    size=0.055 * es, depth=0.012 * es, tilt=0, color='paper', gap=0.05, thickness=0.16)
    pine_tree(kit, pal, f'{p}_Pine1', 0.38, 0.44, scale=1.25, seed=seed)
    pine_tree(kit, pal, f'{p}_Pine2', 0.52, 0.18, scale=0.85, seed=seed)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.50, 0.46, scale=0.85, seed=seed, color='leaf_light')
    pebble_path(kit, pal, f'{p}_Path', seed, [(-0.05, 0.64), (0.0, 0.30), (-0.08, -0.05), (-0.02, -0.42)])
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (-0.52, -0.10), radius=0.10, count=7)
    shrubs(kit, pal, f'{p}_Shrub', seed + 2, [(0.30, -0.28, 0.06), (-0.30, 0.68, 0.05)])
    boulders(kit, pal, f'{p}_Rock', seed + 3, [(0.60, -0.30, 0.04), (-0.66, 0.12, 0.03)])
    fence(kit, pal, f'{p}_Fence', seed, (-0.68, -0.42), (0.28, -0.58), posts=6, height=0.09)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 4, count=13,
                avoid=[(-0.12, 0.16, 0.22), (0.38, 0.44, 0.18), (-0.50, 0.46, 0.18)])


def build_subject_ethics(kit, pal, seed=1.4):
    p = 'Subject_ethics_law'
    # Golden balance scale on a stepped stone base.
    sx, sy = 0.0, 0.26
    sz = position_on_island(sx, sy, seed)
    es = 1.45
    kit.cyl(f'{p}_ScaleStepLow', 0.16 * es, 0.035 * es, (sx, sy, sz + 0.016 * es), pal['stone'], seg=16, radius_top=0.15 * es)
    kit.cyl(f'{p}_ScaleStepHigh', 0.11 * es, 0.03 * es, (sx, sy, sz + 0.048 * es), pal['cream'], seg=16, radius_top=0.10 * es)
    gold = pal.f('gold', 0.25, 0.75)
    kit.cyl(f'{p}_ScalePost', 0.016 * es, 0.30 * es, (sx, sy, sz + 0.21 * es), gold, radius_top=0.010 * es, seg=10)
    kit.sphere(f'{p}_ScaleHub', 0.022 * es, (sx, sy, sz + 0.365 * es), gold, seg=10)
    kit.box(f'{p}_ScaleBeam', (0.38 * es, 0.018 * es, 0.016 * es), (sx, sy, sz + 0.365 * es), gold, rot=(0, -0.05, 0), bevel=0.004)
    for k, side in enumerate((-1, 1)):
        hx = sx + side * 0.18 * es
        kit.cyl(f'{p}_ScaleChain_{k}', 0.004 * es, 0.13 * es, (hx, sy, sz + 0.30 * es), gold, seg=5, bevel=0)
        kit.lathe(f'{p}_ScalePan_{k}', [(r * es, z * es) for r, z in
                  [(0.0, 0.0), (0.055, 0.004), (0.07, 0.02), (0.072, 0.026), (0.004, 0.022)]],
                  (hx, sy, sz + 0.21 * es), gold, seg=18)
        kit.sphere(f'{p}_ScaleWeight_{k}', 0.022 * es, (hx, sy, sz + 0.255 * es), pal.f('red' if side > 0 else 'lake', 0.4), seg=10)
    # Stone pillars flanking the scale, with a lintel.
    for k, side in enumerate((-1, 1)):
        px = sx + side * 0.42
        pz = position_on_island(px, sy, seed)
        kit.cyl(f'{p}_Pillar_{k}', 0.058, 0.42, (px, sy, pz + 0.22), pal.f('cream', 0.7), seg=12)
        kit.box(f'{p}_PillarCap_{k}', (0.14, 0.14, 0.028), (px, sy, pz + 0.44), pal['stone'], bevel=0.004)
        kit.box(f'{p}_PillarBase_{k}', (0.15, 0.15, 0.032), (px, sy, pz + 0.024), pal['stone'], bevel=0.004)
    broadleaf_tree(kit, pal, f'{p}_TreeL', -0.55, 0.42, scale=0.85, seed=seed)
    broadleaf_tree(kit, pal, f'{p}_TreeR', 0.55, 0.48, scale=0.75, seed=seed + 1, color='leaf_light')
    pebble_path(kit, pal, f'{p}_Path', seed, [(0.0, 0.66), (0.0, 0.30), (0.0, -0.10), (0.0, -0.50)], width=0.065)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 2, (-0.45, -0.16), radius=0.10, count=7)
    flower_bed(kit, pal, f'{p}_Bed2', seed + 3, (0.45, -0.22), radius=0.09, count=6)
    boulders(kit, pal, f'{p}_Rock', seed + 4, [(-0.66, -0.30, 0.04), (0.64, 0.10, 0.035)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 5, count=13, avoid=[(0.0, 0.26, 0.26)])


def build_subject_art(kit, pal, seed=0.9):
    p = 'Subject_art'
    # Easel with a framed painting facing the viewer.
    ex, ey = 0.0, 0.28
    ez = position_on_island(ex, ey, seed)
    es = 1.50
    for k, (dx, tilt) in enumerate(((-0.13, 0.16), (0.13, -0.16), (0.0, 0.30))):
        kit.cyl(f'{p}_EaselLeg_{k}', 0.010 * es, 0.30 * es, (ex + dx * es, ey + (0.05 if k < 2 else 0.10) * es, ez + 0.14 * es),
                pal['wood'], rot=(tilt * 0.6 if k < 2 else 0.22, 0, 0), seg=8)
    kit.box(f'{p}_EaselShelf', (0.24 * es, 0.12 * es, 0.024 * es), (ex, ey - 0.05 * es, ez + 0.13 * es), pal['wood'], rot=(-0.2, 0, 0), bevel=0.004)
    kit.box(f'{p}_CanvasFrame', (0.24 * es, 0.10 * es, 0.20 * es), (ex, ey - 0.02 * es, ez + 0.245 * es), pal['wood'], rot=(-0.22, 0, 0), bevel=0.005)
    kit.box(f'{p}_Canvas', (0.21 * es, 0.022 * es, 0.17 * es), (ex, ey - 0.034 * es, ez + 0.255 * es), pal.f('sky', 0.6), rot=(-0.22, 0, 0), bevel=0.003)
    # Painted landscape on the canvas: sun, hills, tree.
    kit.cyl(f'{p}_PaintingSun', 0.018 * es, 0.004 * es, (ex + 0.055 * es, ey - 0.047 * es, ez + 0.29 * es), pal.f('gold', 0.5), seg=12,
            rot=(math.pi / 2 - 0.22, 0, 0))
    kit.sphere(f'{p}_PaintingHillL', 0.05 * es, (ex - 0.05 * es, ey - 0.047 * es, ez + 0.215 * es), pal.f('mint', 0.7), seg=12,
               scale=(1.2, 0.2, 0.6))
    kit.sphere(f'{p}_PaintingHillR', 0.05 * es, (ex + 0.05 * es, ey - 0.047 * es, ez + 0.20 * es), pal.f('leaf', 0.7), seg=12,
               scale=(1.1, 0.2, 0.5))
    # Palette with paint wells and brushes on the grass.
    px, py = -0.36, -0.20
    pz = position_on_island(px, py, seed)
    kit.lathe(f'{p}_Palette', [(0.0, 0.0), (0.12, 0.004), (0.135, 0.014), (0.13, 0.022), (0.0, 0.024)],
              (px, py, pz + 0.004), pal['wood'], seg=24)
    for k, color in enumerate(('coral', 'gold', 'mint', 'lake', 'lavender')):
        a = math.tau * k / 5 + 0.3
        kit.cyl(f'{p}_Paint_{k}', 0.017, 0.006, (px + math.cos(a) * 0.08, py + math.sin(a) * 0.08, pz + 0.026),
                pal.f(color, 0.35), seg=10, bevel=0.002)
    for k in range(3):
        kit.cyl(f'{p}_Brush_{k}', 0.005, 0.16, (px + 0.03 + k * 0.02, py + 0.06, pz + 0.03),
                pal['wood'], rot=(1.35, 0, 0.2 + k * 0.1), seg=6, bevel=0)
        kit.cyl(f'{p}_BrushTip_{k}', 0.007, 0.02, (px + 0.03 + k * 0.02, py + 0.06 + 0.075, pz + 0.055),
                pal.f(('coral', 'lake', 'gold')[k], 0.4), rot=(1.35, 0, 0.2 + k * 0.1), seg=6, bevel=0)
    # Flower patch beside the easel, like the reference bouquet.
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.34, 0.02), radius=0.13, count=10)
    flower_bed(kit, pal, f'{p}_Bed2', seed + 2, (-0.40, 0.30), radius=0.09, count=6)
    shrubs(kit, pal, f'{p}_Shrub', seed + 3, [(0.48, 0.42, 0.06), (-0.10, -0.48, 0.05)])
    boulders(kit, pal, f'{p}_Rock', seed + 4, [(0.58, -0.28, 0.04), (-0.62, -0.10, 0.03)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 5, count=7, avoid=[(0.0, 0.28, 0.22), (-0.36, -0.20, 0.16)])


def build_subject_pe(kit, pal, seed=1.7):
    p = 'Subject_pe_health'
    # Oval running track with lanes and an infield pitch.
    tx, ty = 0.0, 0.20
    tz = position_on_island(tx, ty, seed)
    es = 1.45
    kit.cyl(f'{p}_TrackBed', 0.20 * es, 0.03 * es, (tx, ty, tz + 0.008 * es), pal.f('coral', 0.65), seg=28, scale=(1.55, 1.0, 1.0))
    for r, color, width in ((0.185, 'white', 0.006), (0.145, 'white', 0.006), (0.105, 'white', 0.006)):
        kit.cyl(f'{p}_TrackLine_{color}_{r}', r * es, 0.032 * es, (tx, ty, tz + 0.009 * es), pal.f(color, 0.6), seg=28,
                scale=(1.55, 1.0, 1.0))
    kit.cyl(f'{p}_Pitch', 0.095 * es, 0.036 * es, (tx, ty, tz + 0.011 * es), pal['grass'], seg=24, scale=(1.5, 1.0, 1.0))
    kit.box(f'{p}_PitchMidline', (0.003 * es, 0.17 * es, 0.004), (tx, ty, tz + 0.03 * es), pal.f('white', 0.6), bevel=0)
    for side in (-1, 1):
        kit.box(f'{p}_GoalPost_{side}', (0.008 * es, 0.008 * es, 0.05 * es), (tx + side * 0.13 * es, ty - 0.04 * es, tz + 0.05 * es),
                pal.f('white', 0.5), bevel=0.002)
        kit.box(f'{p}_GoalPostB_{side}', (0.008 * es, 0.008 * es, 0.05 * es), (tx + side * 0.13 * es, ty + 0.04 * es, tz + 0.05 * es),
                pal.f('white', 0.5), bevel=0.002)
        kit.box(f'{p}_GoalBar_{side}', (0.008 * es, 0.088 * es, 0.008 * es), (tx + side * 0.13 * es, ty, tz + 0.075 * es),
                pal.f('white', 0.5), bevel=0.002)
    kit.sphere(f'{p}_Ball', 0.03 * es, (tx + 0.05 * es, ty - 0.02 * es, tz + 0.058 * es), pal.f('white', 0.4), seg=16)
    for k in range(3):
        a = math.tau * k / 3
        kit.sphere(f'{p}_BallPatch_{k}', 0.011 * es, (tx + 0.05 * es + math.cos(a) * 0.022 * es, ty - 0.02 * es + math.sin(a) * 0.022 * es,
                                                  tz + 0.062 * es), pal.f('ink', 0.5), seg=6)
    # Flagpole with pennant.
    fx, fy = 0.40, 0.46
    fz = position_on_island(fx, fy, seed)
    kit.cyl(f'{p}_FlagPole', 0.008, 0.42, (fx, fy, fz + 0.21), pal.f('paper', 0.4), seg=8)
    kit.extrude(f'{p}_Flag', [(0.0, 0.0), (0.15, 0.04), (0.0, 0.08)], 0.006, (fx, fy, fz + 0.36),
                pal.f('red', 0.55), rot=(90, 0, 90))
    kit.sphere(f'{p}_FlagTop', 0.012, (fx, fy, fz + 0.43), pal.f('gold', 0.3, 0.6), seg=8)
    # Water bottle and towel.
    bx, by = -0.42, -0.30
    bz = position_on_island(bx, by, seed)
    kit.cyl(f'{p}_Bottle', 0.022, 0.08, (bx, by, bz + 0.04), pal.f('aqua', 0.3), seg=12)
    kit.cyl(f'{p}_BottleCap', 0.012, 0.014, (bx, by, bz + 0.086), pal.f('lake', 0.4), seg=10)
    kit.box(f'{p}_Towel', (0.10, 0.05, 0.008), (bx + 0.10, by + 0.04, bz + 0.012), pal.f('gold', 0.7),
            rot=(-0.1, 0, 0.4), bevel=0.003)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.52, 0.46, scale=0.8, seed=seed, color='leaf_light')
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.56, -0.18), radius=0.08, count=5)
    boulders(kit, pal, f'{p}_Rock', seed + 2, [(-0.66, 0.05, 0.035), (0.22, 0.62, 0.03)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 3, count=11, avoid=[(0.0, 0.20, 0.32), (0.40, 0.46, 0.1)])


def build_subject_social(kit, pal, seed=2.3):
    p = 'Subject_personal_social'
    # Community hall with a clock tower.
    hx, hy = -0.04, 0.28
    house(kit, pal, f'{p}_Hall', hx, hy, seed, w=0.40, d=0.30, h=0.22, roof='roof_teal', roof_h=0.15,
          door_side='windows')
    hz = position_on_island(hx, hy, seed)
    ts = 1.35
    kit.box(f'{p}_Tower', (0.09 * ts, 0.09 * ts, 0.34 * ts), (hx, hy + 0.03, hz + 0.17 * ts), pal['plaster'], bevel=0.006)
    kit.box(f'{p}_TowerBelfry', (0.11 * ts, 0.11 * ts, 0.05 * ts), (hx, hy + 0.03, hz + 0.35 * ts), pal['cream'], bevel=0.005)
    for side in (-1, 1):
        kit.box(f'{p}_BelfryOpen_{side}', (0.05 * ts, 0.012, 0.026 * ts), (hx, hy + 0.03 + side * 0.056 * ts, hz + 0.35 * ts),
                pal.f('ink', 0.7), bevel=0.002)
    kit.lathe(f'{p}_TowerRoof', [(r * ts, z * ts) for r, z in [(0.09, 0.0), (0.085, 0.008), (0.0, 0.10)]],
              (hx, hy + 0.03, hz + 0.375 * ts), pal['roof_red'], seg=4, rot=(0, 0, math.pi / 4))
    kit.cyl(f'{p}_TowerSpire', 0.006 * ts, 0.06 * ts, (hx, hy + 0.03, hz + 0.50 * ts), pal.f('gold', 0.3, 0.6), radius_top=0.001, seg=6)
    kit.cyl(f'{p}_ClockFace', 0.035 * ts, 0.012 * ts, (hx, hy - 0.018 * ts, hz + 0.27 * ts), pal['paper'], seg=18,
            rot=(math.pi / 2, 0, 0))
    kit.box(f'{p}_ClockHour', (0.004, 0.004, 0.020), (hx, hy - 0.026, hz + 0.277), pal.f('ink', 0.5), rot=(0.6, 0, 0), bevel=0)
    kit.box(f'{p}_ClockMinute', (0.004, 0.004, 0.028), (hx, hy - 0.026, hz + 0.272), pal.f('ink', 0.5), rot=(-0.3, 0.5, 0), bevel=0)
    # Small houses either side + community trees.
    for k, (dx, dz_off, roof) in enumerate(((-0.44, 0.0, 'roof_red'), (0.44, 0.01, 'roof_violet'))):
        sx = hx + dx
        sz = position_on_island(sx, hy, seed)
        hs = 1.40
        kit.box(f'{p}_House_{k}', (0.13 * hs, 0.11 * hs, 0.09 * hs), (sx, hy, sz + 0.05 * hs), pal['plaster'], bevel=0.005)
        kit.lathe(f'{p}_HouseRoof_{k}', [(r * hs, z * hs) for r, z in [(0.10, 0.0), (0.095, 0.006), (0.0, 0.07)]],
                  (sx, hy, sz + 0.095 * hs), pal[roof], seg=4, rot=(0, 0, math.pi / 4))
        window(kit, pal, f'{p}_HouseWin_{k}', (sx, hy - 0.058 * hs, sz + 0.055 * hs), (0.035 * hs, 0.032 * hs), 'front')
    broadleaf_tree(kit, pal, f'{p}_Tree1', -0.52, -0.06, scale=0.9, seed=seed)
    broadleaf_tree(kit, pal, f'{p}_Tree2', 0.54, -0.10, scale=0.75, seed=seed + 1, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.30, 0.60, scale=0.8, seed=seed)
    # Enclosure wall + gate opening.
    wall_run(kit, pal, f'{p}_WallA', seed, (0.10, -0.52), (0.66, -0.30), height=0.10)
    wall_run(kit, pal, f'{p}_WallB', seed, (-0.66, -0.30), (-0.20, -0.56), height=0.10)
    kit.sphere(f'{p}_WallLampL', 0.016, (-0.20, -0.56, position_on_island(-0.20, -0.56, seed) + 0.12), pal['lantern'], seg=8)
    kit.sphere(f'{p}_WallLampR', 0.016, (0.10, -0.52, position_on_island(0.10, -0.52, seed) + 0.12), pal['lantern'], seg=8)
    pebble_path(kit, pal, f'{p}_Path', seed, [(-0.04, 0.62), (-0.04, 0.20), (-0.02, -0.20), (-0.05, -0.62)], width=0.06)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 2, (0.44, 0.14), radius=0.08, count=6)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 3, count=7, avoid=[(-0.04, 0.28, 0.24)])


def build_subject_it(kit, pal, seed=2.7):
    p = 'Subject_information_technology'
    # Observatory dome.
    dx, dy = -0.20, 0.30
    dz = position_on_island(dx, dy, seed)
    ds = 1.45
    kit.cyl(f'{p}_DomeBase', 0.16 * ds, 0.10 * ds, (dx, dy, dz + 0.05 * ds), pal.f('cream', 0.7), seg=20)
    kit.sphere(f'{p}_DomeShell', 0.155 * ds, (dx, dy, dz + 0.095 * ds), pal.f('aqua', 0.3), seg=28,
               scale=(1.0, 1.0, 0.85))
    for k in range(3):
        kit.cyl(f'{p}_DomeBand_{k}', (0.158 - k * 0.01) * ds, 0.008 * ds, (dx, dy, dz + (0.11 + k * 0.045) * ds),
                pal.f('paper', 0.5), seg=28, rot=(0.0, 0, 0))
    kit.box(f'{p}_DomeSlit', (0.04 * ds, 0.02 * ds, 0.20 * ds), (dx, dy - 0.14 * ds, dz + 0.14 * ds), pal.f('ink', 0.5),
            rot=(0.42, 0, 0), bevel=0.004)
    kit.cyl(f'{p}_Telescope', 0.022 * ds, 0.18 * ds, (dx + 0.01 * ds, dy - 0.13 * ds, dz + 0.24 * ds), pal.f('paper', 0.4),
            rot=(0.6, 0, 0.1), seg=12)
    # Robot with visor, antenna and arms.
    rx, ry = 0.26, 0.28
    rz = position_on_island(rx, ry, seed)
    rs = 1.45
    kit.cyl(f'{p}_RobotBody', 0.055 * rs, 0.10 * rs, (rx, ry, rz + 0.06 * rs), pal.f('paper', 0.45), radius_top=0.045 * rs, seg=16)
    kit.sphere(f'{p}_RobotHead', 0.052 * rs, (rx, ry, rz + 0.15 * rs), pal.f('paper', 0.4), seg=18)
    kit.box(f'{p}_RobotVisor', (0.070 * rs, 0.020 * rs, 0.030 * rs), (rx, ry - 0.043 * rs, rz + 0.155 * rs), pal.f('ink', 0.3), bevel=0.006)
    for side in (-1, 1):
        kit.sphere(f'{p}_RobotEye_{side}', 0.008 * rs, (rx + side * 0.016 * rs, ry - 0.054 * rs, rz + 0.156 * rs), pal['glass'], seg=8)
        kit.cyl(f'{p}_RobotArm_{side}', 0.010 * rs, 0.07 * rs, (rx + side * 0.065 * rs, ry, rz + 0.07 * rs), pal.f('paper', 0.45),
                rot=(0, side * 0.5, 0), seg=8)
    kit.cyl(f'{p}_RobotAntenna', 0.004 * rs, 0.06 * rs, (rx, ry, rz + 0.22 * rs), pal.f('lake', 0.4), seg=6)
    kit.sphere(f'{p}_RobotAntennaTip', 0.012 * rs, (rx, ry, rz + 0.25 * rs), pal['lantern'], seg=8)
    # Solar panel on a stand + workstation screen.
    sx, sy = 0.50, 0.50
    sz = position_on_island(sx, sy, seed)
    kit.cyl(f'{p}_SolarStand', 0.010, 0.12, (sx, sy, sz + 0.06), pal.f('stone', 0.6), seg=8)
    kit.box(f'{p}_SolarPanel', (0.15, 0.10, 0.010), (sx, sy, sz + 0.13), pal.f('lake', 0.25), rot=(-0.6, 0, -0.35), bevel=0.003)
    for k in range(3):
        kit.box(f'{p}_SolarGrid_{k}', (0.145, 0.003, 0.011), (sx, sy, sz + 0.13), pal.f('paper', 0.5),
                rot=(-0.6, 0, -0.35), bevel=0)
    kit.box(f'{p}_Desk', (0.16, 0.07, 0.016), (-0.48, -0.10, position_on_island(-0.48, -0.10, seed) + 0.09),
            pal['wood'], bevel=0.004)
    for side in (-1, 1):
        kit.cyl(f'{p}_DeskLeg_{side}', 0.006, 0.09, (-0.48 + side * 0.06, -0.10,
                                                     position_on_island(-0.48, -0.10, seed) + 0.045),
                pal['wood'], seg=6)
    kit.box(f'{p}_Screen', (0.10, 0.012, 0.07), (-0.48, -0.10, position_on_island(-0.48, -0.10, seed) + 0.14),
            pal['glass'], bevel=0.004)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.52, 0.52, scale=0.75, seed=seed, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.58, 0.10, scale=0.8, seed=seed)
    pebble_path(kit, pal, f'{p}_Path', seed, [(-0.20, 0.62), (-0.10, 0.30), (-0.02, 0.0), (-0.05, -0.42)], width=0.055)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.10, -0.22), radius=0.08, count=6)
    boulders(kit, pal, f'{p}_Rock', seed + 2, [(0.62, -0.22, 0.04), (-0.62, 0.05, 0.035)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 3, count=11, avoid=[(-0.20, 0.30, 0.22), (0.26, 0.28, 0.16)])


SUBJECT_BUILDERS = {
    'chinese': build_subject_chinese,
    'mathematics': build_subject_mathematics,
    'english': build_subject_english,
    'ethics_law': build_subject_ethics,
    'art': build_subject_art,
    'pe_health': build_subject_pe,
    'personal_social': build_subject_social,
    'information_technology': build_subject_it,
}


# ---------------------------------------------------------------------------
# Helpers for B/C items: upright facing planes, glyph signs, relief letters
# ---------------------------------------------------------------------------

def upright_plane(kit, pal, prefix, anchor, width, height, material, facing=-1, lean=0.0,
                  thickness=0.03, bevel=0.01, rise=0.012):
    """A slab standing on the island facing ``-Y`` (facing=-1) or ``+Y``.

    Returns ``(x, y_face, z_centre)`` so glyphs can be drawn on its front.
    """
    x, y = anchor
    z = position_on_island(x, y, 0.0)
    cz = z + abs(rise) + height / 2
    cy = y + facing * (thickness / 2)
    kit.box(f'{prefix}_Slab', (width, thickness, height), (x, cy, cz), material,
            rot=(lean, 0, 0), bevel=bevel)
    return x, cy + facing * (thickness / 2 + 0.002), cz


def relief_letters(kit, pal, prefix, text, x, y, z, size=0.06, depth=0.02, color='ink',
                   gap=None, thickness=0.16, tilt=0.0):
    gap = gap if gap is not None else size * 0.78
    draw_glyphs(kit, pal, prefix, text, x, y, z, size=size, depth=depth, tilt=tilt,
                color=color, gap=gap, thickness=thickness)


def signboard(kit, pal, prefix, anchor, width, height, text, depth_of_glyph=0.05,
              facing=-1, lean=0.0, frame_color='cream', face_color='paper',
              glyph_color='ink', post=True, size=None, gap_ratio=0.72):
    """Large upright stone signboard with raised 3D glyphs on its face.

    Reads at sprite scale: thick framed slab (``width`` x ``height`` metres),
    a recessed lighter inset and glyph strokes whose spacing is derived from
    the board width so long strings such as ``0,1`` still fit.
    """
    x, y = anchor
    z = position_on_island(x, y, 0.0)
    thickness = 0.06
    if post:
        kit.box(f'{prefix}_Post', (width * 0.42, 0.09, 0.08), (x, y + 0.02, z + 0.03),
                pal['stone'], bevel=0.01)
        base_z = z + 0.03
    else:
        base_z = z
    cz = base_z + height / 2
    cy = y + facing * (thickness / 2)
    kit.box(f'{prefix}_Board', (width, thickness, height), (x, cy, cz), pal[frame_color],
            rot=(lean, 0, 0), bevel=min(0.012, width * 0.06))
    inset_w, inset_h = width * 0.84, height * 0.80
    kit.box(f'{prefix}_Inset', (inset_w, thickness * 0.5, inset_h),
            (x, cy + facing * (thickness * 0.30), cz), pal[face_color],
            rot=(lean, 0, 0), bevel=0.006)
    glyph_z = cz
    face_y = cy + facing * (thickness * 0.20)
    # Backing fills the space behind raised strokes so each glyph object touches.
    kit.box(f'{prefix}_GlyphBacking', (inset_w, thickness * 0.5, inset_h),
            (x, cy, cz), pal[face_color], rot=(lean, 0, 0), bevel=0.003)
    # Move the glyph plane into the board so even the longest strokes overlap
    # the inset at the 0.03 m contact tolerance.
    face_y = cy + facing * (thickness * 0.05)
    glyph_size = size if size is not None else min(inset_h * 0.72, inset_w * 0.9 / max(1, len(text)))
    # Raised strokes are separate objects; a shallow backing plate keeps them
    # bridged to the board without changing the illustrated glyph silhouette.
    kit.box(f'{prefix}_GlyphBackingFace', (inset_w, depth_of_glyph * 1.5, inset_h),
            (x, face_y, cz), pal[face_color],
            rot=(lean, 0, 0), bevel=0.004)
    # Derive spacing from the board width, not the glyph height. A tall board
    # with a short string otherwise spaces strokes so far apart that they stop
    # touching the board/neighbouring strokes at contact-tolerance scale.
    gap = 0.0
    draw_glyphs(kit, pal, f'{prefix}_Glyphs', text, x, face_y, glyph_z,
                size=glyph_size, depth=depth_of_glyph, tilt=lean, color=glyph_color,
                gap=gap, thickness=0.30)
    # A centre spine guarantees that glyph groups sharing a plaque form one
    # connected assembly even when decorative strokes leave intentional gaps.
    kit.box(f'{prefix}_GlyphSpine', (gap * max(1, len(text) - 1) + 0.06,
                                     depth_of_glyph * 1.2, max(glyph_size * 0.86, 0.12)),
            (x, face_y, glyph_z), pal.f(glyph_color, 0.5), rot=(lean, 0, 0), bevel=0.003)
    return x, face_y, glyph_z


def fraction_sign(kit, pal, prefix, anchor, width=0.34, height=0.30, num='1', den='2', **kwargs):
    """Signboard with a stacked fraction (numerator, bar, denominator)."""
    x, y = anchor
    z = position_on_island(x, y, 0.0)
    kit.box(f'{prefix}_Post', (width * 0.4, 0.09, 0.08), (x, y + 0.02, z + 0.03), pal['stone'], bevel=0.01)
    cz = z + 0.03 + height / 2
    thickness = 0.06
    cy = y - thickness / 2
    kit.box(f'{prefix}_Board', (width, thickness, height), (x, cy, cz), pal['cream'], bevel=0.012)
    kit.box(f'{prefix}_Inset', (width * 0.84, thickness * 0.5, height * 0.84), (x, cy - thickness * 0.3, cz),
            pal['paper'], bevel=0.006)
    face_y = cy - thickness * 0.56
    digit = min(width * 0.42, height * 0.34)
    draw_glyphs(kit, pal, f'{prefix}_Num', num, x, face_y, cz + height * 0.22, size=digit,
                depth=0.05, color='ink', gap=0.05, thickness=0.20)
    kit.box(f'{prefix}_Bar', (width * 0.56, 0.022, height * 0.045), (x, face_y - 0.004, cz),
            pal.f('ink', 0.5), bevel=0.004)
    draw_glyphs(kit, pal, f'{prefix}_Den', den, x, face_y, cz - height * 0.22, size=digit,
                depth=0.05, color='ink', gap=0.05, thickness=0.20)
    return x, face_y, cz


def pie_chart(kit, pal, prefix, centre, radius, height, fractions, colors, facing=-1):
    """Standing pie chart made of tapered wedge prisms (fractions of a circle)."""
    x, y = centre
    z = position_on_island(x, y, 0.0)
    base = z + height * 0.42
    start = math.pi / 2
    for k, (frac, color) in enumerate(zip(fractions, colors)):
        sweep = frac * math.tau
        kit.cyl(f'{prefix}_Wedge_{k}', radius, height, (x, y, base), pal.f(color, 0.5),
                seg=max(4, int(48 * frac)), rot=(math.pi / 2, 0, start + sweep / 2), bevel=0.006)
        start += sweep
    # Rim ring and a small handle to sell the "pie slice" read.
    kit.cyl(f'{prefix}_Rim', radius * 1.04, height * 0.30, (x, y + facing * height * 0.45, base),
            pal['cream'], seg=40, rot=(math.pi / 2, 0, 0), bevel=0.004)
    return base


# ---------------------------------------------------------------------------
# B: seven mathematics domain islands
# ---------------------------------------------------------------------------

def build_domain_fractions(kit, pal, seed=0.2):
    p = 'Domain_Fractions'
    # Standing pie chart: three quarters cream, one quarter coral (the theme).
    pie_chart(kit, pal, f'{p}_Pie', (0.24, 0.06), 0.38, 0.16, [0.25, 0.75], ['coral', 'cream'])
    # Big 1/2 stone sign, the second theme symbol of this island.
    fraction_sign(kit, pal, f'{p}_Sign', (-0.30, 0.22), width=0.66, height=0.64, num='1', den='2')
    # A served quarter slice tilted beside the pie.
    kit.cyl(f'{p}_Slice', 0.12, 0.13, (0.56, -0.26, position_on_island(0.56, -0.26) + 0.09),
            pal.f('coral', 0.5), seg=12, rot=(math.pi / 2 - 0.5, 0, 0.4), bevel=0.006)
    for k, (dx, dy, s_) in enumerate(((0.44, 0.22, 0.034), (0.56, 0.12, 0.024), (0.30, 0.30, 0.02))):
        kit.blob(f'{p}_Crumb_{k}', (dx, dy, position_on_island(dx, dy) + s_ * 0.6), (s_, s_, s_ * 0.7),
                 pal['cream'], seed=k, subdiv=1)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.50, 0.42, scale=0.8, seed=seed, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.52, 0.40, scale=0.9, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.50, -0.02), radius=0.07, count=5)
    flower_bed(kit, pal, f'{p}_Bed2', seed + 2, (-0.50, -0.10), radius=0.06, count=4)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10, avoid=[(0.24, 0.06, 0.38), (-0.30, 0.22, 0.32)])



def build_domain_decimal(kit, pal, seed=0.7):
    p = 'Domain_Decimal'
    # The theme symbol: a large standing "0,1" board dominating the island.
    signboard(kit, pal, f'{p}_Sign', (0.02, 0.16), 0.82, 0.50, '8', size=0.38, lean=-0.06,
              frame_color='cream', glyph_color='ink', gap_ratio=0.45, depth_of_glyph=0.16)
    # Decimal-place staircase: tenths, hundredths, thousandths blocks.
    for k, (dx, hgt, color) in enumerate(((-0.34, 0.13, 'gold'), (-0.46, 0.18, 'mint'), (-0.58, 0.09, 'lavender'))):
        sx = dx
        sy = -0.18
        sz = position_on_island(sx, sy)
        kit.box(f'{p}_PlaceBlock_{k}', (0.10, 0.10, hgt + 0.04), (sx, sy, sz + hgt / 2 - 0.01), pal.f(color, 0.5),
                bevel=0.008)
    broadleaf_tree(kit, pal, f'{p}_Tree', 0.44, 0.36, scale=0.85, seed=seed)
    pine_tree(kit, pal, f'{p}_Pine', -0.52, 0.46, scale=0.8, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.44, -0.10), radius=0.07, count=5)
    boulders(kit, pal, f'{p}_Rock', seed, [(0.34, 0.44, 0.03), (-0.24, 0.46, 0.028)])
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10, avoid=[(0.02, 0.16, 0.42)])



def build_domain_percentage(kit, pal, seed=1.3):
    p = 'Domain_Percentage'
    # Big golden percent sculpture standing on a stone plinth (the theme).
    cx, cy = 0.0, 0.16
    cz = position_on_island(cx, cy)
    gold = pal.f('gold', 0.28, 0.55)
    kit.box(f'{p}_Plinth', (0.40, 0.20, 0.10), (cx, cy + 0.01, cz + 0.05), pal['stone'], bevel=0.012)
    base = cz + 0.10
    ring = [(0.080, -0.028), (0.126, -0.020), (0.134, 0.0), (0.126, 0.020), (0.080, 0.028),
            (0.080, 0.006), (0.100, 0.0), (0.080, -0.006)]
    kit.lathe(f'{p}_RingTop', ring, (cx - 0.11, cy, base + 0.32), gold, seg=28, rot=(math.pi / 2, 0, 0), bevel=0)
    kit.lathe(f'{p}_RingBottom', ring, (cx + 0.11, cy, base + 0.10), gold, seg=28, rot=(math.pi / 2, 0, 0), bevel=0)
    kit.cyl(f'{p}_Slash', 0.048, 0.50, (cx, cy, base + 0.28), gold, seg=14, rot=(0, 0.62, 0))
    # Coin stacks and a money sack.
    for k in range(3):
        for lvl in range(k + 1):
            px = 0.36 + k * 0.075
            kit.cyl(f'{p}_Coin_{k}_{lvl}', 0.042, 0.020, (px, -0.20, position_on_island(px, -0.20) + 0.004 + lvl * 0.016),
                    pal.f('gold', 0.3, 0.5), seg=14, bevel=0.002)
    kit.blob(f'{p}_Sack', (-0.42, -0.16, position_on_island(-0.42, -0.16) + 0.06), (0.075, 0.07, 0.075),
             pal.f('wood_light', 0.7), seed=3, subdiv=1)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.46, 0.44, scale=0.85, seed=seed, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.46, 0.44, scale=0.9, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.46, 0.06), radius=0.07, count=5)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10, avoid=[(0.0, 0.16, 0.34)])



def build_domain_ratio(kit, pal, seed=1.9):
    p = 'Domain_Ratio'
    # Balance scale with a blue and a pink ball, the theme (enlarged).
    sx, sy = 0.0, 0.16
    sz = position_on_island(sx, sy)
    kit.cyl(f'{p}_Base', 0.18, 0.07, (sx, sy, sz + 0.035), pal['stone'], seg=18, radius_top=0.16)
    gold = pal.f('gold', 0.28, 0.6)
    kit.cyl(f'{p}_Post', 0.017, 0.38, (sx, sy, sz + 0.24), gold, radius_top=0.011, seg=10)
    kit.box(f'{p}_Beam', (0.50, 0.02, 0.017), (sx, sy, sz + 0.43), gold, rot=(0, 0.04, 0), bevel=0.004)
    for k, (side, ball) in enumerate(((-1, 'lake'), (1, 'coral'))):
        hx = sx + side * 0.24
        kit.cyl(f'{p}_Chain_{k}', 0.004, 0.16, (hx, sy, sz + 0.35), gold, seg=5, bevel=0)
        kit.lathe(f'{p}_Pan_{k}', [(0.0, 0.0), (0.098, 0.006), (0.118, 0.032), (0.120, 0.042), (0.006, 0.037)],
                  (hx, sy, sz + 0.255), gold, seg=18)
        kit.sphere(f'{p}_Ball_{k}', 0.075, (hx, sy, sz + 0.365), pal.f(ball, 0.35), seg=20)
    # 2:1 ratio blocks beside the scale.
    for k, (hgt, color, count) in enumerate(((0.06, 'lake', 1), (0.06, 'coral', 2))):
        for i in range(count):
            bx = 0.44 + k * 0.17
            by = -0.20
            bz = position_on_island(bx, by)
            kit.box(f'{p}_RatioBlock_{k}_{i}', (0.11, 0.11, hgt), (bx, by, bz + hgt / 2 + i * hgt),
                    pal.f(color, 0.5), bevel=0.008)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.50, 0.46, scale=0.8, seed=seed, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.50, -0.24, scale=0.85, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (-0.40, -0.22), radius=0.08, count=5)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=9, avoid=[(0.0, 0.16, 0.34)])


def build_domain_geometry(kit, pal, seed=2.5):
    p = 'Domain_Geometry'
    # A cluster of large solid shapes standing on the plateau (the theme).
    props = [
        (-0.22, 0.18, 'cube', 0.32, 'lake'),
        (0.26, 0.16, 'sphere', 0.23, 'coral'),
        (0.0, -0.20, 'pyramid', 0.34, 'mint'),
        (0.44, -0.18, 'cylinder', 0.10, 'gold'),
        (-0.44, -0.14, 'cone', 0.12, 'lavender'),
    ]
    for k, (x, y, kind, s_, color) in enumerate(props):
        z = position_on_island(x, y)
        mat = pal.f(color, 0.45)
        if kind == 'cube':
            kit.box(f'{p}_Shape_{k}', (s_, s_, s_), (x, y, z + s_ / 2), mat, rot=(0, 0, 0.35), bevel=0.02)
        elif kind == 'sphere':
            kit.sphere(f'{p}_Shape_{k}', s_ / 2, (x, y, z + s_ * 0.42), mat, seg=24)
        elif kind == 'pyramid':
            kit.lathe(f'{p}_Shape_{k}', [(s_ * 0.78, 0.0), (0.0, s_ * 1.1)], (x, y, z), mat, seg=4,
                      rot=(0, 0, math.pi / 4), bevel=0.005)
        elif kind == 'cylinder':
            kit.cyl(f'{p}_Shape_{k}', s_ / 2, s_ * 1.4, (x, y, z + s_ * 0.7), mat, seg=20, bevel=0.008)
        else:
            kit.cyl(f'{p}_Shape_{k}', s_ / 2, s_ * 1.6, (x, y, z + s_ * 0.8), mat, radius_top=0.002, seg=20)
    # Protractor arch behind the shapes.
    arc = [(0.46 * math.cos(a), 0.46 * math.sin(a)) for a in [math.pi * i / 12 for i in range(13)]]
    for k, ((x0, y0), (x1, y1)) in enumerate(zip(arc, arc[1:])):
        kit.box(f'{p}_Protractor_{k}', (math.hypot(x1 - x0, y1 - y0) + 0.14, 0.15, 0.10),
                ((x0 + x1) / 2, 0.50, position_on_island(0, 0.50) + 0.02 + (y0 + y1) / 2),
                pal.f('paper', 0.45), rot=(0, -math.atan2(y1 - y0, x1 - x0), 0), bevel=0.004)
    broadleaf_tree(kit, pal, f'{p}_Tree', -0.78, 0.20, scale=0.75, seed=seed, color='leaf_light')
    pine_tree(kit, pal, f'{p}_Pine', 0.78, 0.20, scale=0.8, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.46, 0.02), radius=0.07, count=4)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10)



def build_domain_measurement(kit, pal, seed=3.1):
    p = 'Domain_Measurement'
    # Big standing ruler with numbered ticks, the theme symbol (enlarged).
    rx, ry = 0.0, 0.14
    rz = position_on_island(rx, ry)
    kit.box(f'{p}_Ruler', (0.84, 0.07, 0.26), (rx, ry, rz + 0.14), pal.f('gold', 0.6), rot=(0, 0, -0.05),
            bevel=0.01)
    kit.box(f'{p}_RulerPost', (0.14, 0.10, 0.12), (rx, ry + 0.02, rz + 0.04), pal['stone'], bevel=0.01)
    for k in range(13):
        px = rx - 0.31 + k * 0.052
        tick = 0.10 if k % 6 == 0 else 0.06
        kit.box(f'{p}_Tick_{k}', (0.014, 0.076, tick), (px, ry, rz + 0.17 - 0.065 + tick / 2),
                pal.f('ink', 0.6), rot=(0, 0, -0.05), bevel=0)
    # Measuring jug, weights and a tape roll.
    jx, jy = -0.40, 0.38
    kit.cyl(f'{p}_Jug', 0.08, 0.17, (jx, jy, position_on_island(jx, jy) + 0.085), pal.f('aqua', 0.15),
            seg=18, radius_top=0.06)
    kit.cyl(f'{p}_JugWater', 0.07, 0.09, (jx, jy, position_on_island(jx, jy) + 0.05), pal.f('lake', 0.15), seg=18)
    for k in range(3):
        px = 0.38 + k * 0.09
        kit.box(f'{p}_Weight_{k}', (0.075, 0.075, 0.075 - k * 0.016),
                (px, -0.18, position_on_island(px, -0.18) + 0.038 - k * 0.008),
                pal.f('stone_dark', 0.7), bevel=0.008)
    kit.lathe(f'{p}_Tape', [(0.04, 0.0), (0.065, 0.0), (0.065, 0.04), (0.04, 0.04)], (0.44, 0.40,
              position_on_island(0.44, 0.40) + 0.02), pal.f('coral', 0.5), seg=18)
    broadleaf_tree(kit, pal, f'{p}_Tree', 0.46, 0.44, scale=0.78, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (-0.46, -0.14), radius=0.07, count=5)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10, avoid=[(0.0, 0.14, 0.42)])



def build_domain_number(kit, pal, seed=3.7):
    p = 'Domain_Number'
    # Overlapping coloured number blocks 1, 2, 3, like the reference (enlarged).
    digits = [('1', -0.30, 0.34, 'coral'), ('2', 0.0, 0.42, 'gold'), ('3', 0.30, 0.36, 'lavender')]
    for k, (digit, x, h, color) in enumerate(digits):
        y = 0.14
        z = position_on_island(x, y)
        kit.box(f'{p}_Block_{k}', (0.30, 0.22, h), (x, y, z + h / 2), pal.f(color, 0.5),
                rot=(0, 0, 0.10 * (k - 1)), bevel=0.018)
        draw_glyphs(kit, pal, f'{p}_Digit_{k}', digit, x, y - 0.096, z + h / 2, size=0.21,
                    depth=0.05, color='paper', gap=0.09, thickness=0.20)
    # Number line along the front edge.
    kit.box(f'{p}_NumberLine', (0.64, 0.014, 0.008), (0.0, -0.20, position_on_island(0, -0.20) + 0.014),
            pal.f('ink', 0.6), bevel=0.001)
    for k in range(7):
        px = -0.30 + k * 0.10
        kit.cyl(f'{p}_NumberDot_{k}', 0.012, 0.014, (px, -0.20, position_on_island(px, -0.20) + 0.02),
                pal.f(('coral', 'gold', 'mint', 'lake', 'lavender', 'coral', 'gold')[k], 0.5), seg=8)
    pine_tree(kit, pal, f'{p}_Pine', -0.50, 0.44, scale=0.85, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed1', seed + 1, (0.46, 0.44), radius=0.07, count=5)
    grass_tufts(kit, pal, f'{p}_Grass', seed + 2, count=10, avoid=[(0.0, 0.14, 0.42)])



def build_closeup_cottage(kit, pal, origin=(0.0, 0.0), seed=4.0):
    p = 'CloseUp_Cottage'
    ox, oy = origin
    house(kit, pal, f'{p}_House', ox, oy + 0.10, 0.0, w=0.46, d=0.36, h=0.28, roof='roof_red', roof_h=0.22,
          ridge_along='x')
    # Flag on the roof ridge.
    fx = ox - 0.12
    fz = 0.60 + 0.22 + 0.28
    kit.cyl(f'{p}_FlagPole', 0.008, 0.30, (fx, oy + 0.10, fz + 0.10), pal['wood'], seg=8)
    kit.extrude(f'{p}_Flag', [(0.0, 0.0), (0.14, 0.03), (0.0, 0.06)], 0.006, (fx, oy + 0.10, fz + 0.17),
                pal.f('gold', 0.5), rot=(90, 0, 90))
    # Porch roof and lamp.
    kit.box(f'{p}_Porch', (0.18, 0.10, 0.016), (ox, oy - 0.16, 0.27), pal['roof_red'], rot=(0.3, 0, 0), bevel=0.004)
    for side in (-1, 1):
        kit.cyl(f'{p}_PorchPost_{side}', 0.008, 0.20, (ox + side * 0.075, oy - 0.21, 0.16), pal['wood'], seg=6)
    kit.box(f'{p}_PorchFoot', (0.19, 0.20, 0.50), (ox, oy - 0.18, 0.45), pal['stone'], bevel=0.008)
    # Flower boxes under the windows + garden beds either side.
    for side in (-1, 1):
        kit.box(f'{p}_FlowerBox_{side}', (0.11, 0.04, 0.035), (ox + side * 0.15, oy - 0.20, 0.20),
                pal['wood'], bevel=0.004)
        for k in range(3):
            kit.sphere(f'{p}_BoxFlower_{side}_{k}', 0.014, (ox + side * 0.15 - 0.03 + k * 0.03, oy - 0.21, 0.225),
                       pal.f(('coral', 'gold', 'blossom')[k], 0.5), seg=8)
    flower_bed(kit, pal, f'{p}_BedL', seed, (ox - 0.82, oy - 0.48), radius=0.16, count=12, scale=1.3)
    flower_bed(kit, pal, f'{p}_BedR', seed + 1, (ox + 0.82, oy - 0.50), radius=0.14, count=10, scale=1.3)
    broadleaf_tree(kit, pal, f'{p}_TreeL', ox - 0.62, oy + 0.30, scale=1.05, seed=seed)
    broadleaf_tree(kit, pal, f'{p}_TreeR', ox + 0.64, oy + 0.22, scale=0.95, seed=seed + 1, color='leaf_light')
    pebble_path(kit, pal, f'{p}_Path', seed, [(ox, oy + 0.06), (ox + 0.02, oy - 0.04), (ox - 0.04, oy - 0.14)],
                width=0.10)
    grass_tufts(kit, pal, f'{p}_Grass', seed, count=8, avoid=[(ox, oy, 0.40)])


def build_closeup_dome(kit, pal, origin=(0.0, 0.0), seed=4.4):
    p = 'CloseUp_Dome'
    ox, oy = origin
    z = position_on_island(ox, oy)
    # Stepped circular platform.
    for k, (r, h) in enumerate(((0.40, 0.05), (0.34, 0.05), (0.28, 0.05))):
        kit.cyl(f'{p}_Step_{k}', r, h, (ox, oy, z + 0.02 + k * 0.045), pal['stone'] if k % 2 else pal['cream'],
                seg=32, bevel=0.008)
    top = z + 0.02 + 3 * 0.045
    # Eight columns.
    for k in range(8):
        a = math.tau * k / 8 + math.pi / 8
        kit.cyl(f'{p}_Column_{k}', 0.024, 0.24, (ox + math.cos(a) * 0.22, oy + math.sin(a) * 0.22, top + 0.12),
                pal.f('cream', 0.7), seg=12)
        kit.box(f'{p}_ColBase_{k}', (0.064, 0.064, 0.02), (ox + math.cos(a) * 0.22, oy + math.sin(a) * 0.22, top + 0.01),
                pal['stone'], bevel=0.004)
    kit.cyl(f'{p}_Entablature', 0.27, 0.04, (ox, oy, top + 0.26), pal['cream'], seg=32, bevel=0.006)
    # Glowing book on a lectern inside.
    kit.cyl(f'{p}_Lectern', 0.045, 0.10, (ox, oy, top + 0.05), pal['stone'], seg=12)
    kit.box(f'{p}_BookCover', (0.13, 0.10, 0.02), (ox, oy, top + 0.115), pal.f('gold', 0.5), rot=(-0.25, 0, 0), bevel=0.004)
    kit.box(f'{p}_BookGlow', (0.11, 0.08, 0.014), (ox, oy, top + 0.128), pal['lantern'], rot=(-0.25, 0, 0), bevel=0.003)
    # Ribbed teal dome with a gold finial.
    profile = [(0.29 * math.cos(t * math.pi / 2), 0.29 * math.sin(t * math.pi / 2)) for t in [i / 10 for i in range(11)]]
    profile = [(0.29, 0.0)] + profile + [(0.0, 0.31)]
    kit.lathe(f'{p}_DomeShell', profile, (ox, oy, top + 0.28), pal['roof_teal'], seg=40, bevel=0.004)
    kit.cyl(f'{p}_DomeUpperStand', 0.11, 0.18, (ox, oy, top + 0.58), pal['roof_teal'], seg=24, bevel=0.004)
    for k in range(8):
        a = math.tau * k / 8 + math.pi / 8
        pts = [(ox + math.cos(a) * 0.288 * math.cos(t * 1.3), oy + math.sin(a) * 0.288 * math.cos(t * 1.3),
                top + 0.29 + 0.30 * math.sin(t * 1.3)) for t in [i / 8 for i in range(9)]]
        kit.tube(f'{p}_DomeRib_{k}', pts, 0.008, pal.f('cream', 0.6))
    kit.cyl(f'{p}_DomeBaseRing', 0.30, 0.03, (ox, oy, top + 0.29), pal['cream'], seg=40, bevel=0.004)
    kit.sphere(f'{p}_Finial', 0.03, (ox, oy, top + 0.62), pal.f('gold', 0.3, 0.6), seg=14)
    kit.cyl(f'{p}_FinialPin', 0.006, 0.06, (ox, oy, top + 0.66), pal.f('gold', 0.3, 0.6), seg=6)
    flower_bed(kit, pal, f'{p}_BedL', seed, (ox - 0.48, oy + 0.34), radius=0.12, count=8, scale=1.2)
    flower_bed(kit, pal, f'{p}_BedR', seed + 1, (ox + 0.48, oy + 0.34), radius=0.11, count=7, scale=1.2)
    broadleaf_tree(kit, pal, f'{p}_Tree', ox + 0.52, oy + 0.36, scale=0.9, seed=seed)
    pebble_path(kit, pal, f'{p}_Path', seed, [(ox, oy - 0.40), (ox, oy - 0.70), (ox + 0.06, oy - 0.95)], width=0.09)


def build_closeup_gate(kit, pal, origin=(0.0, 0.0), seed=4.8):
    p = 'CloseUp_Gate'
    ox, oy = origin
    z = position_on_island(ox, oy)
    # Two squat stone towers flanking an arched wooden gate.
    for side in (-1, 1):
        tx = ox + side * 0.26
        kit.cyl(f'{p}_Tower_{side}', 0.10, 0.34, (tx, oy, z + 0.17), pal['stone'], radius_top=0.092, seg=8,
                rot=(0, 0, math.pi / 8))
        kit.cyl(f'{p}_TowerBand_{side}', 0.108, 0.024, (tx, oy, z + 0.30), pal['cream'], seg=8, rot=(0, 0, math.pi / 8))
        kit.lathe(f'{p}_TowerRoof_{side}', [(0.12, 0.0), (0.115, 0.01), (0.0, 0.10)], (tx, oy, z + 0.34),
                  pal['roof_red'], seg=8, rot=(0, 0, math.pi / 8))
        for k in (-1, 1):
            kit.box(f'{p}_ArrowSlit_{side}_{k}', (0.012, 0.03, 0.05), (tx + k * 0.03, oy - 0.095, z + 0.22),
                    pal.f('ink', 0.7), bevel=0.002)
        kit.box(f'{p}_Torch_{side}', (0.02, 0.02, 0.03), (tx - side * 0.09, oy - 0.06, z + 0.20), pal['lantern'],
                bevel=0.004)
    # Arch, door and lock.
    arch = [(-0.17 * math.cos(a), 0.17 * math.sin(a)) for a in [math.pi * i / 8 for i in range(9)]]
    for k, ((x0, h0), (x1, h1)) in enumerate(zip(arch, arch[1:])):
        kit.box(f'{p}_ArchStone_{k}', (math.hypot(x1 - x0, h1 - h0) + 0.01, 0.16, 0.035),
                (ox + (x0 + x1) / 2, oy, z + 0.22 + (h0 + h1) / 2), pal['stone'],
                rot=(0, -math.atan2(h1 - h0, x1 - x0), 0), bevel=0.004)
    kit.box(f'{p}_DoorLeaf', (0.30, 0.03, 0.24), (ox, oy - 0.02, z + 0.12), pal['wood'], bevel=0.006)
    for k in range(5):
        kit.box(f'{p}_DoorPlank_{k}', (0.008, 0.012, 0.23), (ox - 0.12 + k * 0.06, oy - 0.036, z + 0.12),
                pal['bark'], bevel=0.001)
    for ry in (0.06, 0.18):
        kit.box(f'{p}_DoorBand_{ry}', (0.30, 0.008, 0.014), (ox, oy - 0.04, z + ry), pal.f('ink', 0.6), bevel=0.002)
    gold = pal.f('gold', 0.25, 0.7)
    kit.box(f'{p}_LockBody', (0.07, 0.03, 0.06), (ox, oy - 0.06, z + 0.13), gold, bevel=0.01)
    kit.cyl(f'{p}_LockShackleL', 0.008, 0.05, (ox - 0.017, oy - 0.06, z + 0.17), gold, seg=6)
    kit.cyl(f'{p}_LockShackleR', 0.008, 0.05, (ox + 0.017, oy - 0.06, z + 0.17), gold, seg=6)
    kit.box(f'{p}_LockShackle', (0.042, 0.012, 0.010), (ox, oy - 0.06, z + 0.192), gold, bevel=0.003)
    kit.cyl(f'{p}_LockKeyhole', 0.007, 0.006, (ox, oy - 0.077, z + 0.13), pal.f('ink', 0.6), seg=8, rot=(math.pi / 2, 0, 0))
    # Banner over the arch + steps + flanking greenery.
    kit.extrude(f'{p}_Banner', [(-0.10, 0.0), (0.10, 0.0), (0.10, 0.08), (0.0, 0.055), (-0.10, 0.08)], 0.008,
                (ox, oy - 0.06, z + 0.40), pal.f('lavender', 0.6), rot=(90, 0, 0))
    for k in range(2):
        kit.box(f'{p}_Step_{k}', (0.26 - k * 0.03, 0.06, 0.02), (ox, oy - 0.10 - k * 0.05, z + 0.010 + k * 0.005),
                pal['stone'], bevel=0.004)
    broadleaf_tree(kit, pal, f'{p}_TreeL', ox - 0.52, oy + 0.20, scale=0.85, seed=seed)
    pine_tree(kit, pal, f'{p}_PineR', ox + 0.52, oy + 0.24, scale=0.95, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed', seed + 1, (ox + 0.74, oy + 0.56), radius=0.09, count=7, scale=1.2)
    grass_tufts(kit, pal, f'{p}_Grass', seed, count=7, avoid=[(ox, oy, 0.34)])


def build_closeup_monument(kit, pal, origin=(0.0, 0.0), seed=5.2, label='1/2'):
    p = 'CloseUp_FractionMonument'
    ox, oy = origin
    z = position_on_island(ox, oy)
    # Obelisk-style monument with a big fraction plaque.
    kit.box(f'{p}_Plinth', (0.40, 0.24, 0.06), (ox, oy, z + 0.03), pal['stone'], bevel=0.01)
    kit.box(f'{p}_Shaft', (0.22, 0.14, 0.46), (ox, oy, z + 0.29), pal['cream'], bevel=0.01)
    kit.lathe(f'{p}_Capstone', [(0.17, 0.0), (0.0, 0.12)], (ox, oy, z + 0.52), pal.f('gold', 0.35, 0.4), seg=4,
              rot=(0, 0, math.pi / 4), bevel=0.004)
    kit.sphere(f'{p}_Finial', 0.026, (ox, oy, z + 0.66), pal.f('coral', 0.4), seg=12)
    # Front plaque with the fraction.
    kit.box(f'{p}_Plaque', (0.20, 0.03, 0.30), (ox, oy - 0.09, z + 0.30), pal['paper'], bevel=0.01)
    if '/' in label:
        num, den = label.split('/')
        relief_letters(kit, pal, f'{p}_Num', num, ox, oy - 0.108, z + 0.365, size=0.055, color='ink')
        kit.box(f'{p}_Bar', (0.10, 0.012, 0.008), (ox, oy - 0.107, z + 0.30), pal.f('ink', 0.5), bevel=0.002)
        relief_letters(kit, pal, f'{p}_Den', den, ox, oy - 0.108, z + 0.235, size=0.055, color='ink')
    else:
        relief_letters(kit, pal, f'{p}_Label', label, ox, oy - 0.108, z + 0.30, size=0.06, color='ink', gap=0.055)
    # Side pie slice sculpture.
    kit.cyl(f'{p}_Pie', 0.13, 0.05, (ox + 0.30, oy + 0.02, z + 0.10), pal['cream'], seg=28,
            rot=(math.pi / 2 - 0.35, 0, 0), bevel=0.006)
    kit.cyl(f'{p}_PieSlice', 0.13, 0.055, (ox + 0.30, oy - 0.01, z + 0.10), pal.f('coral', 0.5), seg=8,
            rot=(math.pi / 2 - 0.35, 0, 0.9), bevel=0.005)
    kit.cyl(f'{p}_PieStand', 0.03, 0.08, (ox + 0.30, oy + 0.04, z + 0.04), pal['stone'], seg=8)
    pine_tree(kit, pal, f'{p}_Pine', ox - 0.30, oy + 0.18, scale=0.8, seed=seed)
    flower_bed(kit, pal, f'{p}_Bed', seed + 1, (ox - 0.62, oy - 0.78), radius=0.06, count=5)


# ---------------------------------------------------------------------------
# Hero planet, subject icons and the close-up sky island
# ---------------------------------------------------------------------------

def build_hero_globe(kit, pal):
    """Illustrated miniature planet for panel A: sea, land shelves, tiny trees."""
    p = 'HeroGlobe'
    kit.sphere(f'{p}_Sea', 1.0, (0, 0, 0), pal['globe'], seg=48)
    # Land shelves: flattened blobs hugging the sphere surface.
    for k in range(7):
        a = math.tau * k / 7 + 0.3
        tilt = 0.5 + (k % 3) * 0.35
        cx = math.cos(a) * math.cos(tilt) * 0.92
        cy = math.sin(a) * math.cos(tilt) * 0.92
        cz = math.sin(tilt) * 0.92
        kit.blob(f'{p}_Land_{k}', (cx, cy, cz), (0.26, 0.20, 0.12), pal.f('mint', 0.7),
                 seed=k * 5 + 1, subdiv=2, rot=(0, 0, a))
        kit.blob(f'{p}_LandRim_{k}', (cx * 0.98, cy * 0.98, cz * 0.98 - 0.02), (0.30, 0.24, 0.10),
                 pal.f('leaf', 0.75), seed=k * 5 + 2, subdiv=2, rot=(0, 0, a))
    for k in range(14):
        a = math.tau * k / 14
        tilt = 0.25 + (k % 5) * 0.28
        r = 1.0
        x = math.cos(a) * math.cos(tilt) * r
        y = math.sin(a) * math.cos(tilt) * r
        zc = math.sin(tilt) * r
        kit.sphere(f'{p}_Tree_{k}', 0.035, (x, y, zc), pal.f('pine', 0.8), seg=8, scale=(1, 1, 1.4))
    for k in range(4):
        a = math.tau * k / 4 + 0.2
        kit.blob(f'{p}_Cloud_{k}', (math.cos(a) * 0.40, math.sin(a) * 0.40, 0.46 - k * 0.03),
                 (0.40, 0.30, 0.20), pal.f('white', 0.9), seed=1, subdiv=2)
    # Oversized illustration-style mathematical set square on a podium.
    kit.cyl(f'{p}_Podium', 0.44, 0.18, (0, -0.34, -0.02), pal['cream'], seg=32, bevel=0.01)
    kit.extrude(f'{p}_SetSquare',
                [(-0.54, -0.18), (0.54, -0.18), (0.0, 0.60), (-0.08, 0.44), (0.0, -0.18),
                 (-0.34, -0.18), (0.0, 0.34), (-0.43, -0.18)],
                0.06, (0, -0.50, 0.02), pal.f('lavender', 0.35), rot=(90, 0, 0))
    kit.extrude(f'{p}_SetSquareInner', [(-0.29, -0.10), (0.02, -0.10), (0.0, 0.20)],
                0.07, (0, -0.56, 0.02), pal.f('gold', 0.35), rot=(90, 0, 0))
    kit.lathe(f'{p}_Pedestal', [(0.34, 0.0), (0.30, 0.06), (0.10, 0.10), (0.10, 0.12), (0.0, 0.12)],
              (0, 0, -1.14), pal['cream'], seg=24)


def build_subject_symbol(kit, pal, subject, color):
    """Large, readable subject badge matching the reference label icons."""
    p = f'SubjectSymbolIcon_{subject}'
    ink = pal.f('ink', 0.55)
    cream = pal['cream']
    gold = pal.f('gold', 0.3, 0.5)
    kit.cyl(f'{p}_Disc', 0.40, 0.08, (0, 0, 0), pal.f(color, 0.35), seg=40,
            rot=(math.pi / 2, 0, 0), bevel=0.01)
    kit.cyl(f'{p}_Rim', 0.43, 0.035, (0, 0.02, 0), cream, seg=40,
            rot=(math.pi / 2, 0, 0), bevel=0.006)
    kit.cyl(f'{p}_Inset', 0.35, 0.012, (0, -0.035, 0), pal.f(color, 0.25), seg=40,
            rot=(math.pi / 2, 0, 0), bevel=0.004)
    y = -0.055
    if subject == 'chinese':
        # Open-book emblem.
        for side in (-1, 1):
            kit.box(f'{p}_Page_{side}', (0.19, 0.022, 0.25), (side * 0.10, y, 0.0), cream,
                    rot=(0, 0, side * 8), bevel=0.008)
        kit.box(f'{p}_Spine', (0.025, 0.025, 0.28), (0, y - 0.002, 0), ink, bevel=0.004)
    elif subject == 'mathematics':
        kit.extrude(f'{p}_Triangle', [(-0.23, -0.16), (0.23, -0.16), (0.0, 0.24)], 0.025,
                    (0, y, 0), gold, rot=(90, 0, 0))
        kit.box(f'{p}_Bar', (0.26, 0.018, 0.018), (0, y - 0.01, -0.02), ink, bevel=0.004)
    elif subject == 'english':
        kit.box(f'{p}_Book', (0.46, 0.03, 0.30), (0, y, 0), cream, bevel=0.012)
        draw_glyphs(kit, pal, f'{p}_ABC', 'ABC', 0, y - 0.03, 0.01,
                    size=0.20, depth=0.012, color='ink', gap=0.15, thickness=0.12)
    elif subject == 'ethics_law':
        kit.cyl(f'{p}_Post', 0.022, 0.34, (0, y, 0), gold, seg=10)
        kit.box(f'{p}_Beam', (0.42, 0.02, 0.02), (0, y, 0.10), gold, bevel=0.004)
        for side in (-1, 1):
            kit.cyl(f'{p}_Chain_{side}', 0.005, 0.12, (side * 0.18, y, 0.03), gold, seg=6)
            kit.cyl(f'{p}_Pan_{side}', 0.085, 0.015, (side * 0.18, y, -0.04), gold, seg=16)
    elif subject == 'art':
        kit.cyl(f'{p}_Palette', 0.25, 0.025, (0, y, 0), cream, seg=28)
        for k, col in enumerate(('coral', 'gold', 'mint', 'lake', 'lavender')):
            a = math.tau * k / 5
            kit.cyl(f'{p}_Paint_{k}', 0.032, 0.012,
                    (math.cos(a) * 0.15, y - 0.02, math.sin(a) * 0.15), pal.f(col, 0.4), seg=10)
    elif subject == 'pe_health':
        for side in (-1, 1):
            kit.box(f'{p}_Lane_{side}', (0.035, 0.02, 0.38), (side * 0.15, y, 0), cream, bevel=0.006)
        kit.cyl(f'{p}_Ball', 0.11, 0.035, (0, y - 0.01, 0), ink, seg=18)
    elif subject == 'personal_social':
        kit.box(f'{p}_House', (0.36, 0.03, 0.26), (0, y, -0.03), cream, bevel=0.012)
        kit.extrude(f'{p}_Roof', [(-0.23, 0.0), (0.23, 0.0), (0, 0.17)], 0.025,
                    (0, y - 0.03, 0.10), gold, rot=(90, 0, 0))
        kit.box(f'{p}_Door', (0.08, 0.02, 0.12), (0, y - 0.03, -0.10), ink, bevel=0.004)
    else:
        kit.box(f'{p}_Head', (0.34, 0.03, 0.27), (0, y, 0.03), cream, bevel=0.02)
        for side in (-1, 1):
            kit.cyl(f'{p}_Eye_{side}', 0.035, 0.012, (side * 0.08, y - 0.03, 0.06), ink, seg=10)
        kit.cyl(f'{p}_Antenna', 0.012, 0.13, (0, y, 0.25), gold, seg=8)


def rim_foliage(kit, pal, prefix, seed=0.0, count=16):
    """Clumps of grass and flowers along the plateau rim, like the reference."""
    rng = random.Random(int(seed * 100) + 17)
    for i in range(count):
        a = math.tau * i / count + rng.uniform(-0.12, 0.12)
        r = artkit.island_radius(a, seed) * rng.uniform(0.86, 0.97)
        x, y = r * math.cos(a), r * math.sin(a)
        z = artkit.island_top(x, y, seed)
        c = pal.f(artkit.FLOWER_COLORS[i % 4], 0.55)
        kit.blob(f'{prefix}_RimBush_{i}', (x, y, z + 0.03), (0.075, 0.075, 0.05), pal['shrub'],
                 seed=i * 3 + 5, subdiv=1)
        for k in range(3):
            ka = a + rng.uniform(-0.3, 0.3)
            kr = r + rng.uniform(-0.03, 0.03)
            fx, fy = kr * math.cos(ka), kr * math.sin(ka)
            kit.sphere(f'{prefix}_RimFlower_{i}_{k}', 0.018, (fx, fy, artkit.island_top(fx, fy, seed) + 0.055),
                       c, seg=8)


def build_sky_island(kit, pal, seed=0.0):
    """The floating green island under the three close-up landmarks in panel C."""
    p = 'IslandLandmarks'
    set_island_seed(seed)
    mesh = artkit.heightfield_island_mesh(f'{p}_Surface', segments=96, seed=seed)
    kit.mesh_obj(f'{p}_Surface', mesh, (0, 0, 0), [pal['grass'], pal['rock']], smooth=True)


BUILDERS = {
    'subject': SUBJECT_BUILDERS,
    'domain': {
        'fractions': build_domain_fractions,
        'decimal': build_domain_decimal,
        'percentage': build_domain_percentage,
        'ratio': build_domain_ratio,
        'geometry': build_domain_geometry,
        'measurement': build_domain_measurement,
        'number': build_domain_number,
    },
}
