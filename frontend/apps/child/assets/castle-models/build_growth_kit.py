"""Five-stage modular subject buildings for the knowledge castle.

Run from the repository root:
    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python frontend/apps/child/assets/castle-models/build_growth_kit.py

Writes public/models/castle/growth/<subject>-lv<N>.glb (8 subjects x 5 stages)
plus central-keep.glb. Every model shares one ground anchor: origin at the
plot centre, floor at z=0, footprint inside a 4.4 x 3.6 m plot, front = +Y.

Colours are plain Principled values (no procedural nodes) so the glTF
exporter keeps them as baseColorFactor.
"""
import math
import os
import sys

import bpy

sys.path.insert(0, '/Users/vincentruan/.claude/skills/blender-modeler/scripts')
import modelkit as mk  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../../..'))
OUT = os.path.join(ROOT, 'frontend/apps/child/public/models/castle/growth')
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- palette (linear RGB)
C = {
    'stone':      (0.62, 0.52, 0.36),
    'stone_light': (0.80, 0.70, 0.52),
    'stone_white': (0.88, 0.82, 0.68),
    'plaster':    (0.86, 0.76, 0.56),
    'wood':       (0.30, 0.17, 0.08),
    'wood_light': (0.50, 0.31, 0.15),
    'thatch':     (0.66, 0.50, 0.20),
    'thatch_dark': (0.48, 0.34, 0.12),
    'gold':       (0.83, 0.58, 0.16),
    'glass':      (0.95, 0.78, 0.42),
    'cream':      (0.95, 0.89, 0.74),
    'brick':      (0.62, 0.30, 0.20),
    'leaf':       (0.22, 0.48, 0.20),
    'blossom':    (0.93, 0.58, 0.68),
    'water':      (0.30, 0.62, 0.74),
}
ROOF = {
    'chinese': (0.72, 0.13, 0.13),
    'mathematics': (0.13, 0.30, 0.68),
    'english': (0.40, 0.24, 0.66),
    'ethics_law': (0.80, 0.52, 0.12),
    'art': (0.74, 0.26, 0.48),
    'pe_health': (0.12, 0.50, 0.34),
    'personal_social': (0.86, 0.50, 0.14),
    'information_technology': (0.08, 0.46, 0.56),
}
_MATS = {}


def mat(key, rough=0.78, metal=0.0):
    """Flat-colour material: survives glTF export as baseColorFactor."""
    name = f'{key}_{int(rough * 100)}_{int(metal * 100)}'
    # `mk.reset_scene()` removes orphaned datablocks between iterations; a
    # cached pointer can therefore be stale even though the material name is
    # still valid. Validate before reuse.
    cached = _MATS.get(name)
    if cached is not None:
        try:
            if cached.name in bpy.data.materials:
                return cached
        except ReferenceError:
            pass
    rgb = ROOF[key] if key in ROOF else C[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*rgb, 1.0)
    m.roughness = rough
    m.metallic = metal
    _MATS[name] = m
    return m


def gold():
    return mat('gold', 0.38, 0.55)


def glass():
    return mat('glass', 0.35)


class Kit:
    """Collects parts for one building; every part is bevelled and shaded."""

    def __init__(self):
        self.parts = []
        self.coll = mk.collection('Kit')

    def _add(self, obj, material, bevel=0.018, smooth=False):
        obj.data.materials.append(material)
        if bevel:
            mk.finish(obj, bevel=bevel, segments=2, angle=32)
        elif smooth:
            mk.shade_smooth(obj)
        for c in list(obj.users_collection):
            c.objects.unlink(obj)
        self.coll.objects.link(obj)
        self.parts.append(obj)
        return obj

    def box(self, name, size, loc, material, rot=(0, 0, 0), bevel=0.018):
        return self._add(mk.box(name, size, loc, rot), material, bevel)

    def cyl(self, name, r, h, loc, material, rt=None, seg=20, rot=(0, 0, 0), bevel=0.012):
        return self._add(mk.cylinder(name, r, h, loc, rot, seg, radius_top=rt), material, bevel)

    def cone(self, name, r, h, loc, material, seg=16, rot=(0, 0, 0)):
        return self._add(mk.cylinder(name, r, h, loc, rot, seg, radius_top=0.0), material, 0, True)

    def sphere(self, name, r, loc, material, seg=16):
        return self._add(mk.sphere(name, r, loc, segments=seg, rings=10), material, 0, True)

    def lathe(self, name, profile, loc, material, seg=24):
        return self._add(mk.lathe(name, profile, loc, segments=seg), material, 0, True)

    def prism(self, name, points, depth, loc, material, rot=(0, 0, 0)):
        """Extruded outline in the XZ plane (points are (x, z)), thickness along Y."""
        obj = mk.extrude_profile(name, points, depth)
        obj.rotation_euler = (math.pi / 2, 0, 0)
        obj.location = (loc[0], loc[1] + depth / 2, loc[2])
        obj.rotation_euler = (math.pi / 2, rot[1], rot[2])
        return self._add(obj, material, 0.012)

    def gable(self, name, width, depth, rise, base_z, material, overhang=0.22, thick=0.16):
        """Solid gabled roof with real thickness, ridge cap and exposed eaves."""
        half = width / 2 + overhang
        d = depth + overhang * 2
        slope = math.hypot(half, rise)
        angle = math.atan2(rise, half)
        for side in (-1, 1):
            panel = self.box(
                f'{name}_panel_{side}',
                (slope, d, thick),
                (side * half / 2, 0, base_z + rise / 2 + thick * 0.35),
                material,
                rot=(0, -side * angle, 0),
                bevel=0.02,
            )
        self.box(f'{name}_ridge', (0.2, d + 0.06, 0.2), (0, 0, base_z + rise + thick * 0.5), material, bevel=0.03)
        # Overlapping edge tiles break up both long roof edges.
        n = max(4, int(d / 0.28))
        for side in (-1, 1):
            for i in range(n):
                yy = -d / 2 + d * (i + 0.5) / n
                self.box(f'{name}_edge_{side}_{i}', (0.34, d / n * 0.86, 0.07),
                         (side * (half + 0.02), yy, base_z + rise / 2 + thick * 0.5),
                         material, rot=(0, -side * angle, 0), bevel=0.012)
        # Gable end walls fill the triangle under the roof.
        tri = [(-width / 2, 0), (width / 2, 0), (0, rise)]
        for side in (-1, 1):
            self.prism(f'{name}_gable_{side}', tri, 0.12, (0, side * (depth / 2 - 0.06), base_z), mat('plaster'))

    def hip(self, name, width, depth, rise, base_z, material, overhang=0.24, thick=0.16):
        """Pyramidal/hipped roof built from four sloped thick panels."""
        hw, hd = width / 2 + overhang, depth / 2 + overhang
        ridge = max(0.0, (width - depth) / 2)
        pts = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
        top = [(-ridge, 0), (ridge, 0)]
        verts = [(x, y, base_z) for x, y in pts] + [(x, y, base_z + rise) for x, y in top]
        faces = [(0, 1, 4), (1, 5, 4), (1, 2, 5), (2, 3, 5), (3, 4, 5), (3, 0, 4)]
        obj = mk.mesh_from_data(name, verts, faces)
        mk.solidify(obj, thick)
        mk.apply_modifiers(obj)
        out = self._add(obj, material, 0.02)
        n = max(4, int(max(width, depth) / 0.34))
        for i in range(n):
            t = (i + 0.5) / n
            self.box(f'{name}_eave_front_{i}', (width / n * 0.86, 0.24, 0.07),
                     (-width / 2 + width * t, hd + 0.03, base_z + thick * 0.35),
                     material, bevel=0.012)
            self.box(f'{name}_eave_back_{i}', (width / n * 0.86, 0.24, 0.07),
                     (-width / 2 + width * t, -hd - 0.03, base_z + thick * 0.35),
                     material, bevel=0.012)
        return out

    def tiled_cone(
        self, name, cx, cy, base_z, r, h, material, columns=14, courses=5,
    ):
        """
        Staggered shingle courses laid along the slope of a cone.

        Each course has individually bounded tiles, offset by half a tile
        from the row below, with a small gap and a raised outer face. This
        reads as laid roofing at normal viewing distance instead of a stack
        of smooth discs. All tiles are merged into a single mesh object.
        """
        verts = []
        faces = []
        for level in range(courses):
            z0 = base_z + h * level / courses
            z1 = base_z + h * (level + 1) / courses
            r0 = r * (1 - level / courses)
            r1 = r * (1 - (level + 1) / courses)
            offset = (0.5 if level % 2 else 0.0) * (2 * math.pi / columns)
            for j in range(columns):
                a0 = 2 * math.pi * j / columns + offset + 0.012
                a1 = 2 * math.pi * (j + 1) / columns + offset - 0.012
                outer = [
                    (cx + (r0 + 0.03) * math.cos(a0), cy + (r0 + 0.03) * math.sin(a0), z0),
                    (cx + (r0 + 0.03) * math.cos(a1), cy + (r0 + 0.03) * math.sin(a1), z0),
                    (cx + (r1 + 0.03) * math.cos(a1), cy + (r1 + 0.03) * math.sin(a1), z1),
                    (cx + (r1 + 0.03) * math.cos(a0), cy + (r1 + 0.03) * math.sin(a0), z1),
                ]
                inner = [
                    (cx + (r0 + 0.012) * math.cos(a0), cy + (r0 + 0.012) * math.sin(a0), z0),
                    (cx + (r0 + 0.012) * math.cos(a1), cy + (r0 + 0.012) * math.sin(a1), z0),
                    (cx + (r1 + 0.012) * math.cos(a1), cy + (r1 + 0.012) * math.sin(a1), z1),
                    (cx + (r1 + 0.012) * math.cos(a0), cy + (r1 + 0.012) * math.sin(a0), z1),
                ]
                base = len(verts)
                verts.extend(outer + inner)
                faces.extend([
                    (base + 0, base + 1, base + 2, base + 3),
                    (base + 7, base + 6, base + 5, base + 4),
                    (base + 0, base + 4, base + 5, base + 1),
                    (base + 1, base + 5, base + 6, base + 2),
                    (base + 2, base + 6, base + 7, base + 3),
                    (base + 3, base + 7, base + 4, base + 0),
                ])
        return self._add(
            mk.mesh_from_data(name, verts, faces, coll=self.coll), material, 0.004,
        )

    def cone_roof(self, name, r, h, loc, material, seg=16, overhang=0.2):
        """Conical roof with staggered shingle courses."""
        rr = r + overhang * 0.7
        self.cyl(f'{name}_eave', r + overhang, 0.14, (loc[0], loc[1], loc[2] - 0.02), material, rt=rr, seg=seg)
        cone = self.cone(name, rr, h, (loc[0], loc[1], loc[2] + h / 2 + 0.05), material, seg=seg)
        self.tiled_cone(f'{name}_tiles', loc[0], loc[1], loc[2] + 0.05, rr, h, material)
        return cone

    def window(self, name, x, y, z, w=0.42, h=0.6, frame=None, arch=False, facing='front'):
        """Recessed window: stone surround, mullions and warm glass."""
        frame = frame or mat('stone_white')
        rot = (0, 0, 0) if facing == 'front' else (0, 0, math.pi / 2)
        off = 0.03 if facing == 'front' else 0.0
        self.box(f'{name}_surround', (w + 0.16, 0.12, h + 0.16), (x, y, z), frame, rot=rot, bevel=0.014)
        self.box(f'{name}_glass', (w, 0.1, h), (x, y + off, z), glass(), rot=rot, bevel=0.006)
        self.box(f'{name}_mullion_v', (0.04, 0.12, h), (x, y + off + 0.01, z), frame, rot=rot, bevel=0.004)
        self.box(f'{name}_mullion_h', (w, 0.12, 0.04), (x, y + off + 0.01, z), frame, rot=rot, bevel=0.004)
        self.box(f'{name}_sill', (w + 0.26, 0.2, 0.07), (x, y + 0.03, z - h / 2 - 0.1), frame, rot=rot, bevel=0.01)
        if arch:
            radius = w / 2 + 0.07
            _arch(k=self, name=f'{name}_arch_frame', cx=x, cy=y + off + 0.02,
                  base_z=z + h / 2, radius=radius, spring=0,
                  thickness=0.045, material_=frame, seg=8)
            self.box(f'{name}_keystone', (0.14, 0.18, 0.15),
                     (x, y + off + 0.03, z + h / 2 + 0.03), frame, bevel=0.008)
        else:
            self.box(f'{name}_lintel', (w + 0.24, 0.16, 0.09),
                     (x, y, z + h / 2 + 0.12), frame, bevel=0.008)

    def door(self, name, x, y, z, w=0.72, h=1.3, arch=False, frame=None, panel=None):
        frame = frame or mat('stone_white')
        panel = panel or mat('wood')
        self.box(f'{name}_surround', (w + 0.22, 0.16, h + 0.1), (x, y, z + h / 2), frame, bevel=0.016)
        self.box(f'{name}_threshold', (w + 0.3, 0.22, 0.08),
                 (x, y + 0.04, z + 0.04), mat('stone_light'), bevel=0.008)
        for side in (-1, 1):
            self.cyl(f'{name}_jamb_{side}', 0.055, h + 0.16,
                     (x + side * (w / 2 + 0.1), y + 0.07, z + h / 2), frame, seg=10)
        self.box(f'{name}_keystone', (0.16, 0.18, 0.16),
                 (x, y + 0.06, z + h + 0.08), frame, bevel=0.008)
        self.box(f'{name}_panel', (w, 0.12, h), (x, y + 0.04, z + h / 2), panel, bevel=0.012)
        for i in (-1, 1):
            self.box(f'{name}_plank_{i}', (0.03, 0.13, h - 0.1), (x + i * w * 0.22, y + 0.05, z + h / 2), mat('wood_light'), bevel=0.003)
        self.sphere(f'{name}_knob', 0.045, (x + w * 0.3, y + 0.12, z + h * 0.5), gold(), seg=10)
        if arch:
            self.cyl(f'{name}_arch', w / 2 + 0.11, 0.16, (x, y, z + h), frame, seg=16, rot=(math.pi / 2, 0, 0))
            self.cyl(f'{name}_arch_in', w / 2, 0.13, (x, y + 0.04, z + h), panel, seg=16, rot=(math.pi / 2, 0, 0))

    def steps(self, name, x, y, z, width=1.3, count=3, rise=0.12, run=0.26):
        for i in range(count):
            self.box(f'{name}_{i}', (width + i * 0.2, run, rise), (x, y + (count - i - 1) * run + run / 2, z + rise / 2 + i * rise), mat('stone_light'), bevel=0.012)

    def fence(self, name, x0, y0, x1, y1, z, material=None, post=0.5):
        material = material or mat('wood_light')
        length = math.hypot(x1 - x0, y1 - y0)
        n = max(2, int(length / 0.42))
        for i in range(n + 1):
            t = i / n
            self.box(f'{name}_post_{i}', (0.07, 0.07, post), (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z + post / 2), material, bevel=0.008)
        for hz in (post * 0.35, post * 0.78):
            self.box(f'{name}_rail_{hz:.2f}', (length, 0.05, 0.06), ((x0 + x1) / 2, (y0 + y1) / 2, z + hz), material, rot=(0, 0, math.atan2(y1 - y0, x1 - x0)), bevel=0.006)

    def bush(self, name, x, y, z, r=0.28, material=None):
        material = material or mat('leaf')
        self.sphere(f'{name}_a', r, (x, y, z + r * 0.7), material)
        self.sphere(f'{name}_b', r * 0.75, (x + r * 0.6, y + r * 0.2, z + r * 0.5), material)
        self.sphere(f'{name}_c', r * 0.7, (x - r * 0.55, y - r * 0.25, z + r * 0.55), material)

    def flower(self, name, x, y, z, material=None):
        material = material or mat('blossom')
        self.cyl(f'{name}_stem', 0.02, 0.2, (x, y, z + 0.1), mat('leaf'), seg=6, bevel=0)
        self.sphere(f'{name}_head', 0.07, (x, y, z + 0.22), material, seg=8)

    def tree(self, name, x, y, z, height=1.6, crown=None, r=0.55):
        crown = crown or mat('leaf')
        self.cyl(f'{name}_trunk', 0.07, height * 0.5, (x, y, z + height * 0.25), mat('wood'), rt=0.05, seg=8, bevel=0.006)
        self.sphere(f'{name}_crown', r, (x, y, z + height * 0.62), crown)
        self.sphere(f'{name}_crown_b', r * 0.72, (x + r * 0.5, y + r * 0.1, z + height * 0.5), crown)
        self.sphere(f'{name}_crown_c', r * 0.66, (x - r * 0.45, y - r * 0.2, z + height * 0.52), crown)

    def flag(self, name, x, y, z, height=1.2, material=None):
        material = material or mat('gold')
        self.cyl(f'{name}_pole', 0.025, height, (x, y, z + height / 2), mat('wood'), seg=8, bevel=0)
        self.box(f'{name}_cloth', (0.46, 0.03, 0.3), (x + 0.25, y, z + height - 0.2), material, bevel=0.006)

    def lantern(self, name, x, y, z, height=1.1):
        self.cyl(f'{name}_post', 0.035, height, (x, y, z + height / 2), mat('wood'), seg=8, bevel=0)
        self.box(f'{name}_head', (0.18, 0.18, 0.22), (x, y, z + height + 0.08), glass(), bevel=0.02)
        self.cone(f'{name}_cap', 0.16, 0.12, (x, y, z + height + 0.25), mat('wood'), seg=4)

    def courses(self, name, half_w, half_d, front_y, z0, z1, count, material_=None):
        """Thin repeated stone courses wrapping the front and two visible sides."""
        material_ = material_ or mat('stone')
        for i in range(count):
            z = z0 + (z1 - z0) * (i + 0.5) / count
            self.box(f'{name}_front_{i}', (half_w * 2, 0.07, 0.045),
                     (0, front_y + 0.025, z), material_, bevel=0.006)
            for side in (-1, 1):
                self.box(f'{name}_side_{side}_{i}', (0.07, half_d * 2, 0.045),
                         (side * (half_w + 0.025), 0, z), material_, bevel=0.006)

    def quoins(self, name, x, front_y, z0, z1, step=0.25, material_=None):
        """Alternating raised corner blocks, each embedded in the wall."""
        material_ = material_ or mat('stone_white')
        n = max(2, int((z1 - z0) / step))
        for i in range(n + 1):
            z = z0 + (z1 - z0) * i / n
            wide = i % 2 == 0
            self.box(f'{name}_{i}', (0.24 if wide else 0.16, 0.18, 0.12),
                     (x, front_y + 0.045, z), material_, bevel=0.01)

    def balcony(self, name, cx, front_y, z, width=1.5, material_=None):
        """Projecting balcony: deck embedded in the wall, rail on balusters."""
        material_ = material_ or mat('stone_white')
        y = front_y + 0.22
        self.box(f'{name}_deck', (width, 0.52, 0.1), (cx, y, z), material_, bevel=0.014)
        for side in (-1, 1):
            self.box(f'{name}_bracket_{side}', (0.14, 0.38, 0.3),
                     (cx + side * (width / 2 - 0.16), front_y + 0.16, z - 0.18),
                     material_, bevel=0.01)
        for i in range(7):
            x = cx + width * (i / 6 - 0.5)
            self.cyl(f'{name}_baluster_{i}', 0.032, 0.29,
                     (x, y + 0.2, z + 0.19), material_, seg=8)
        self.box(f'{name}_rail', (width + 0.12, 0.08, 0.08),
                 (cx, y + 0.2, z + 0.38), material_, bevel=0.008)

    def courtyard(self, name, y, z, half_span, gate_half, material_=None):
        """Crenellated courtyard wall in two halves, leaving a central gate."""
        material_ = material_ or mat('stone')
        for side in (-1, 1):
            mid = side * (gate_half + half_span) / 2
            width = half_span - gate_half
            self.box(f'{name}_wall_{side}', (width, 0.24, 0.82),
                     (mid, y, z + 0.41), material_, bevel=0.016)
            self.box(f'{name}_coping_{side}', (width + 0.1, 0.32, 0.09),
                     (mid, y, z + 0.86), mat('stone_white'), bevel=0.008)
            for i in range(4):
                self.box(f'{name}_merlon_{side}_{i}', (0.22, 0.26, 0.22),
                         (side * (gate_half + width * (i + 0.5) / 4), y, z + 1.0),
                         material_, bevel=0.01)
            self.cyl(f'{name}_gate_post_{side}', 0.15, 1.14,
                     (side * gate_half, y, z + 0.57), mat('stone_white'), seg=14)
            self.sphere(f'{name}_gate_finial_{side}', 0.11,
                        (side * gate_half, y, z + 1.2), gold())

    def finial(self, name, x, y, z, material_=None):
        """Stacked cone-and-orb roof finial with an embedded base."""
        material_ = material_ or gold()
        self.cyl(f'{name}_base', 0.1, 0.14, (x, y, z + 0.04), mat('stone_white'), seg=10)
        self.cone(f'{name}_spire', 0.13, 0.38, (x, y, z + 0.29), material_, seg=10)
        self.sphere(f'{name}_orb', 0.08, (x, y, z + 0.52), gold(), seg=10)

    def build(self, name):
        """Join all parts into one object per material (few draw calls)."""
        groups = {}
        for p in self.parts:
            key = p.data.materials[0].name
            groups.setdefault(key, []).append(p)
        out = []
        for key, objs in groups.items():
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            joined = bpy.context.view_layer.objects.active
            joined.name = f'{name}_{key}'
            out.append(joined)
        return out


def _beam(k, name, a, b, radius, material_, seg=8):
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    pitch = math.atan2(math.hypot(dx, dy), dz)
    yaw = math.atan2(dy, dx)
    obj = k.cyl(name, radius, length, ((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), material_, seg=seg, bevel=0)
    obj.rotation_euler = (math.pi / 2 - pitch, 0, yaw)
    return obj


def _arch(k, name, cx, cy, base_z, radius, spring, thickness, material_, seg=12):
    y = cy
    for i in range(seg):
        a0 = math.pi * i / seg
        a1 = math.pi * (i + 1) / seg
        p0 = (cx + math.cos(a0) * radius, y, base_z + spring + math.sin(a0) * radius)
        p1 = (cx + math.cos(a1) * radius, y, base_z + spring + math.sin(a1) * radius)
        _beam(k, f'{name}_{i}', p0, p1, thickness, material_, seg=6)
    for side in (-1, 1):
        k.cyl(f'{name}_foot_{side}', thickness, spring + thickness * 2,
              (cx + side * radius, y, base_z + spring / 2), material_, seg=8, bevel=0)


# ---------------------------------------------------------------- stage builders
def base_plinth(k, w=2.6, d=2.2, h=0.18, material=None):
    k.box('plinth', (w, d, h), (0, 0, h / 2), material or mat('stone_light'), bevel=0.03)


def _z(stage):
    return [0.16, 0.22, 0.30, 0.38, 0.46][stage]


def _front(stage):
    return [0.85, 1.00, 1.15, 1.28, 1.36][stage]


def _plot(stage):
    return [(2.8, 2.4), (3.3, 2.7), (3.8, 3.1), (4.4, 3.6), (4.8, 4.1)][stage]


def slope_box(k, name, a, b, width, thick, material):
    """Thick rectangular plank from point a to b, extruded along world Y."""
    ax, az = a
    bx, bz = b
    length = math.hypot(bx - ax, bz - az)
    angle = math.atan2(bz - az, bx - ax)
    x = (ax + bx) / 2
    z = (az + bz) / 2
    # Box long axis is local X; rotate around world Y so the slope lives in XZ.
    return k.box(name, (length, width, thick), (x, 0, z), material,
                 rot=(0, -math.degrees(angle), 0), bevel=0.012)


def roof_shell(k, name, hw, hd, eave, ridge, base, material, tile_mat=None, courses=5):
    """Layered gable roof: solid slopes, thick ridge, overlapping tile courses."""
    for s in (-1, 1):
        slope_box(k, f'{name}_slope_{s}', (0, ridge), (s * hw, base),
                  hd * 2 + 0.34, 0.16, material)
    k.box(f'{name}_ridge', (0.25, hd * 2 + 0.5, 0.18),
          (0, 0, ridge + 0.03), material, bevel=0.025)
    for s in (-1, 1):
        k.prism(f'{name}_gable_{s}', [(-hw, base), (hw, base), (0, ridge)],
                0.14, (0, s * hd, 0), mat('cream'))
        k.box(f'{name}_eave_trim_{s}', (0.12, hd * 2 + 0.42, 0.1),
              (s * (hw + 0.06), 0, base - 0.02), mat('wood'), bevel=0.012)


def wall(k, name, w, d, h, z, material, front_y):
    k.box(f'{name}_body', (w, d, h), (0, 0, z + h / 2), material, bevel=0.035)
    k.courses(f'{name}_course', w / 2, d / 2, front_y,
              z + 0.2, z + h - 0.1, max(3, int(h / 0.26)), mat('stone_light'))
    for x in (-w / 2, w / 2):
        k.quoins(f'{name}_quoin_{x}', x, front_y, z + 0.2, z + h - 0.1,
                 0.26, mat('stone_white'))
    k.box(f'{name}_cornice', (w + 0.18, d + 0.18, 0.13),
          (0, 0, z + h), mat('stone_white'), bevel=0.015)


def _quad_roof(k, name, hw, hd, ridge, base, material, cx=0, cy=0):
    """Four-sided hipped roof; broader centre ridge for wide civic halls."""
    r = max(0.18, hw * 0.30)
    v = [(-hw, -hd, base), (hw, -hd, base), (hw, hd, base), (-hw, hd, base),
         (-r, 0, ridge), (r, 0, ridge)]
    f = [(0, 1, 4), (1, 5, 4), (1, 2, 5), (2, 3, 5), (3, 4, 5), (3, 0, 4), (4, 5, 1), (0, 3, 2, 1)]
    o = mk.mesh_from_data(name, v, f, coll=k.coll)
    mk.solidify(o, 0.16)
    mk.apply_modifiers(o)
    o.location = (cx, cy, 0)
    k._add(o, material, 0.018)
    for s in (-1, 1):
        k.box(f'{name}_eave_{s}', (hw * 1.9, 0.19, 0.12),
              (cx, cy + s * hd, base - 0.02), mat('wood'), bevel=0.01)
    k.box(f'{name}_ridge', (r * 2 + 0.12, 0.18, 0.14),
          (cx, cy, ridge + 0.02), material, bevel=0.02)


def _arched_opening(k, name, cx, fy, base, w, h, material_, depth=0.14):
    k.box(f'{name}_lintel', (w + 0.24, depth, 0.13),
          (cx, fy, base + h + 0.06), material_, bevel=0.012)
    _arch(k, f'{name}_arch', cx, fy + 0.05, base, w / 2, h - w / 2,
          0.055, material_, seg=10)


def _hipped_roof(k, name, hw, hd, ridge, base, material, cx=0, cy=0,
                 ridge_fraction=0.62, tile_mat=None):
    """Hipped roof with a long centre ridge, solid slopes and tile courses."""
    r = max(0.16, hw * ridge_fraction)
    v = [(-hw, -hd, base), (hw, -hd, base), (hw, hd, base), (-hw, hd, base),
         (-r, 0, ridge), (r, 0, ridge)]
    f = [(0, 1, 4), (1, 5, 4), (1, 2, 5), (2, 3, 5), (3, 4, 5), (3, 0, 4),
         (4, 5, 1), (0, 3, 2, 1)]
    o = mk.mesh_from_data(name, v, f, coll=k.coll)
    mk.solidify(o, 0.16)
    mk.apply_modifiers(o)
    o.location = (cx, cy, 0)
    k._add(o, material, 0.018)
    for s in (-1, 1):
        k.box(f'{name}_fascia_{s}', (hw * 2 + 0.12, 0.19, 0.13),
              (cx, cy + s * (hd + 0.05), base - 0.02), mat('wood'), bevel=0.01)
    k.box(f'{name}_ridge', (r * 2 + 0.16, 0.2, 0.16),
          (cx, cy, ridge + 0.03), material, bevel=0.02)
    # Parallel tile strips follow the ridge; never bridge the valley in X.
    tile = tile_mat or mat('brick')
    t = 0.42
    y = cy + hd * t
    z = base + (ridge - base) * (1 - t) + 0.04
    k.box(f'{name}_tile_front', (r * 2 + 0.1, 0.2, 0.05),
          (cx, y, z), tile, bevel=0.008)
    k.box(f'{name}_tile_back', (r * 2 + 0.1, 0.2, 0.05),
          (cx, cy - hd * t, z), tile, bevel=0.008)


def _gable_roof(k, name, hw, hd, ridge, base, material, cx=0, cy=0,
                tile_mat=None):
    """Wide gable with projecting eaves, deep ridge and triangular gable ends."""
    for s in (-1, 1):
        slope_box(k, f'{name}_slope_{s}', (0, ridge), (s * hw, base),
                  hd * 2 + 0.44, 0.2, material)
        k.box(f'{name}_gable_{s}', (0.14, hd * 2 + 0.5, 0.1),
              (s * (hw + 0.09), 0, base - 0.03), mat('wood'), bevel=0.012)
    k.box(f'{name}_ridge', (0.28, hd * 2 + 0.62, 0.22),
          (0, 0, ridge + 0.04), material, bevel=0.025)
    for s in (-1, 1):
        k.prism(f'{name}_pediment_{s}',
                [(-hw + 0.12, base), (hw - 0.12, base), (0, ridge - 0.08)],
                0.14, (0, s * (hd + 0.02), 0), mat('stone_white'))
    tile = tile_mat or mat('brick')
    for s in (-1, 1):
        for i in range(3):
            z = base + (ridge - base) * (i + 0.85) / 3.6
            x = hw * (1 - (z - base) / (ridge - base)) * 0.92
            k.box(f'{name}_tile_{s}_{i}', (0.18, hd * 2 + 0.3, 0.06),
                  (s * x, 0, z), tile, bevel=0.008)
    for s in (-1, 1):
        k.box(f'{name}_shift_{s}', (hw * 1.9, 0.2, 0.11),
              (0, s * hd, base - 0.04), mat('wood'), bevel=0.012)


def _porch(k, name, fy, z, width, roof_z, theme):
    for s in (-1, 1):
        k.cyl(f'{name}_post_{s}', 0.075, roof_z - z,
              (s * width / 2, fy + 0.66, (z + roof_z) / 2), mat('wood'), seg=10)
    k.box(f'{name}_beam', (width + 0.25, 0.16, 0.13),
          (0, fy + 0.66, roof_z), mat('wood'), bevel=0.012)
    k.box(f'{name}_canopy', (width + 0.4, 1.0, 0.11),
          (0, fy + 0.38, roof_z + 0.15), theme, rot=(-14, 0, 0), bevel=0.014)
    k.prism(f'{name}_pediment', [(-width / 2, 0), (width / 2, 0), (0, 0.3)],
            0.12, (0, fy + 0.8, roof_z + 0.2), mat('stone_white'))


def _stage1_cottage(k, subject, z, fy, theme):
    """Small warm thatch cottage: low, steep straw roof, one chimney."""
    wall(k, 'cottage', 2.0, 1.7, 1.05, z, mat('plaster'), fy)
    for x in (-0.92, 0.92):
        k.box(f'timber_post_{x}', (0.1, 0.1, 1.15),
              (x, fy + 0.02, z + 0.6), mat('wood'), bevel=0.01)
    k.box('timber_band', (2.06, 0.1, 0.08), (0, fy + 0.02, z + 0.72),
          mat('wood'), bevel=0.008)
    roof_shell(k, 'thatch', 1.26, 1.01, z + 1.46, z + 2.12, z + 1.1,
               mat('thatch'), mat('thatch_dark'), 4)
    k.box('end_chimney', (0.36, 0.36, 0.78), (0.76, -0.28, z + 1.72),
          mat('brick'), bevel=0.02)
    k.box('chimney_cap', (0.46, 0.46, 0.1), (0.76, -0.28, z + 2.15),
          mat('stone_white'), bevel=0.014)
    k.door('door', 0, fy, z + 0.04, 0.6, 0.92, panel=mat('wood'))
    for x in (-0.6, 0.6):
        k.window(f'win_{x}', x, fy, z + 0.66, 0.32, 0.38, frame=mat('wood'))
    k.bush('garden_left', -1.16, 0.62, z, 0.22)
    k.bush('garden_right', 1.16, 0.62, z, 0.22)


def _stage2_house(k, subject, z, fy, theme):
    """Larger timber-framed house: porch, chimney and a cross-gable."""
    wall(k, 'house', 2.5, 1.95, 1.42, z, mat('plaster'), fy)
    for x in (-1.16, -0.42, 0.42, 1.16):
        k.box(f'frame_post_{x}', (0.09, 0.1, 1.46),
              (x, fy + 0.03, z + 0.73), mat('wood'), bevel=0.008)
    for hz in (0.42, 1.28):
        k.box(f'frame_band_{hz}', (2.5, 0.1, 0.08),
              (0, fy + 0.03, z + hz), mat('wood'), bevel=0.008)
    roof_shell(k, 'house_roof', 1.56, 1.22, z + 1.86, z + 2.62, z + 1.46,
               theme, mat('brick'), 5)
    k.box('house_chimney', (0.38, 0.38, 0.92), (-0.78, -0.3, z + 2.2),
          mat('brick'), bevel=0.02)
    _porch(k, 'front_porch', fy, z, 1.5, z + 1.28, theme)
    k.box('cross_gable', (1.16, 0.78, 1.12), (0, fy + 0.1, z + 2.03),
          mat('cream'), bevel=0.03)
    k.prism('cross_gable_cap', [(-0.72, 0), (0.72, 0), (0, 0.46)],
            0.9, (0, fy + 0.1, z + 2.59), theme)
    k.door('door', 0, fy, z + 0.08, 0.68, 1.1, panel=mat('wood'))
    for x in (-0.85, 0.85):
        k.window(f'win_{x}', x, fy, z + 0.86, 0.4, 0.52, frame=mat('wood'))
    k.window('cross_window', 0, fy + 0.57, z + 2.06, 0.36, 0.4, frame=mat('wood'))
    k.steps('step', 0, fy + 0.12, z, 1.3, 2, 0.1, 0.24)
    k.tree('house_tree', 1.25, -0.85, z, 1.35, mat('leaf'), 0.42)


def _stage3_academy(k, subject, z, fy, theme):
    """Stone academy/civic hall: hipped roof, courtyard and two wings."""
    k.box('academy_body', (2.74, 1.85, 1.78), (0, -0.18, z + 0.89),
          mat('stone_light'), bevel=0.035)
    k.courses('academy_course', 1.37, 0.93, fy - 0.18, z + 0.25, z + 1.62, 6, mat('stone'))
    k.box('academy_cornice', (2.96, 2.08, 0.14), (0, -0.18, z + 1.82),
          mat('stone_white'), bevel=0.018)
    _hipped_roof(k, 'academy_roof', 1.7, 1.28, z + 2.92, z + 1.86,
                 theme, cy=-0.18, ridge_fraction=0.58)
    for s in (-1, 1):
        k.box(f'academy_wing_{s}', (0.82, 1.62, 1.3),
              (s * 1.55, -0.12, z + 0.65), mat('stone_white'), bevel=0.03)
        k.box(f'wing_cornice_{s}', (0.96, 1.76, 0.1),
              (s * 1.55, -0.12, z + 1.32), mat('stone_white'), bevel=0.012)
        roof_shell(k, f'wing_roof_{s}', 0.55, 0.9, z + 1.92, z + 2.32,
                   z + 1.36, theme, mat('brick'), 3)
        k.box(f'wing_roof_{s}_shift', (1.1, 1.8, 0.1),
              (s * 1.55, -0.12, z + 1.36), mat('wood'), bevel=0.01)
        k.window(f'wing_window_{s}', s * 1.55, 0.72, z + 0.72,
                 0.34, 0.48, arch=True)
        for dx in (-0.55, 0, 0.55):
            k.cyl(f'courtyard_post_{s}_{dx}', 0.055, 0.62,
                  (s * 0.94 + dx, fy + 0.52, z + 0.31), mat('stone_white'), seg=8)
    k.box('courtyard_rail_front', (2.4, 0.09, 0.08),
          (0, fy + 0.52, z + 0.62), mat('stone_white'), bevel=0.008)
    k.door('hall_door', 0, fy + 0.02, z + 0.08, 0.78, 1.26,
           arch=True, panel=mat('wood'))
    for x in (-0.82, 0.82):
        k.window(f'hall_window_{x}', x, fy + 0.02, z + 1.02,
                 0.44, 0.62, arch=True)
    k.steps('hall_steps', 0, fy + 0.06, z, 1.4, 3, 0.1, 0.24)
    for s in (-1, 1):
        k.bush(f'academy_bush_{s}', s * 1.95, 0.82, z, 0.25)


def _tower(k, name, x, y, z, r, h, theme, crenel=True):
    k.cyl(f'{name}_shaft', r, h, (x, y, z + h / 2), mat('stone_light'), seg=14)
    k.cyl(f'{name}_belt', r + 0.07, 0.12, (x, y, z + h * 0.7),
          mat('stone_white'), seg=14)
    k.cyl(f'{name}_cap', r + 0.17, 0.14, (x, y, z + h + 0.05),
          mat('stone_white'), seg=14)
    if crenel:
        for i in range(8):
            a = math.tau * i / 8
            k.box(f'{name}_merlon_{i}', (0.2, 0.2, 0.26),
                  (x + math.cos(a) * (r + 0.03), y + math.sin(a) * (r + 0.03),
                   z + h + 0.25), mat('stone_light'), bevel=0.012)
    else:
        _quad_roof(k, f'{name}_roof', r + 0.2, r + 0.2, z + h + 0.72,
                   z + h + 0.1, theme, cx=x, cy=y)
    for i in range(3):
        a = math.tau * i / 3 + math.pi / 2
        k.window(f'{name}_window_{i}', x + math.cos(a) * (r + 0.02),
                 y + math.sin(a) * (r + 0.02), z + h * 0.45,
                 0.24, 0.38, frame=mat('stone_white'))


def _curtain_wall(k, x0, x1, y, z, h, theme):
    wall_w = x1 - x0
    k.box('curtain_front', (wall_w, 0.22, h), ((x0 + x1) / 2, y, z + h / 2),
          mat('stone_light'), bevel=0.025)
    k.box('curtain_walk', (wall_w + 0.1, 0.42, 0.1),
          ((x0 + x1) / 2, y, z + h + 0.03), mat('stone_white'), bevel=0.01)
    for i in range(6):
        x = x0 + wall_w * (i + 0.5) / 6
        k.box(f'curtain_merlon_{i}', (0.22, 0.24, 0.28),
              (x, y, z + h + 0.22), mat('stone_light'), bevel=0.012)
    for s in (-1, 1):
        k.box(f'curtain_side_{s}', (0.22, 1.45, h),
              (s * (wall_w / 2), y - 0.72, z + h / 2),
              mat('stone_light'), bevel=0.02)


def _stage4_castle(k, subject, z, fy, theme):
    """True compact castle: curtain wall, corner towers and a taller keep."""
    gate_half = 0.42
    _curtain_wall(k, -1.75, -gate_half, fy + 0.42, z, 1.12, theme)
    _curtain_wall(k, gate_half, 1.75, fy + 0.42, z, 1.12, theme)
    for s in (-1, 1):
        _tower(k, f'castle_tower_{s}', s * 1.75, fy + 0.38, z, 0.42, 1.85, theme)
    k.box('castle_keep', (2.05, 1.6, 2.36), (0, -0.2, z + 1.18),
          mat('stone_white'), bevel=0.04)
    k.courses('keep_course', 1.02, 0.8, fy - 0.2, z + 0.3, z + 2.2, 8, mat('stone'))
    for x in (-1.02, 1.02):
        k.quoins(f'keep_quoin_{x}', x, fy - 0.2, z + 0.3, z + 2.2,
                 0.3, mat('stone_white'))
    k.box('keep_cornice', (2.22, 1.78, 0.14), (0, -0.2, z + 2.4),
          mat('stone_white'), bevel=0.02)
    _hipped_roof(k, 'keep_roof', 1.32, 1.16, z + 3.14, z + 2.46,
                 theme, cy=-0.2, ridge_fraction=0.58)
    k.box('keep_back_tower', (0.78, 0.78, 2.88), (0, -0.86, z + 1.44),
          mat('stone_light'), bevel=0.035)
    for s in (-1, 1):
        k.box(f'keep_back_merlon_{s}', (0.2, 0.2, 0.28),
              (s * 0.34, -0.86, z + 3.02), mat('stone_light'), bevel=0.01)
    k.box('gatehouse', (1.22, 0.58, 1.68), (0, fy + 0.38, z + 0.84),
          mat('stone_white'), bevel=0.03)
    k.box('gatehouse_cornice', (1.36, 0.7, 0.1),
          (0, fy + 0.38, z + 1.7), mat('stone_white'), bevel=0.012)
    _arched_opening(k, 'castle_gate', 0, fy + 0.72, z, 0.74, 0.92,
                    mat('stone_white'), 0.16)
    k.door('castle_door', 0, fy + 0.72, z + 0.04, 0.62, 0.92,
           arch=True, panel=mat('wood'))
    for x in (-0.66, 0.66):
        k.window(f'keep_window_{x}', x, fy - 0.18, z + 1.78,
                 0.36, 0.54, arch=True)
    k.steps('castle_step', 0, fy + 0.66, z, 1.2, 3, 0.1, 0.22)
    for s in (-1, 1):
        k.finial(f'castle_flag_{s}', s * 1.75, fy + 0.38, z + 2.2, theme)


def _stage5_palace(k, subject, z, fy, theme):
    """Luxury palace: broad three-wing massing, layered roofs and square tower."""
    # Side wings: full-height gabled pavilions with tiled eaves.
    for s in (-1, 1):
        k.box(f'palace_wing_{s}', (1.44, 1.76, 2.12),
              (s * 1.62, -0.12, z + 1.06), mat('stone_white'), bevel=0.04)
        k.courses(f'wing_course_{s}', 0.72, 0.88, 0.78,
                  z + 0.28, z + 1.95, 6, mat('stone_light'))
        k.box(f'wing_cornice_{s}', (1.6, 1.94, 0.15),
              (s * 1.62, -0.12, z + 2.16), mat('stone_white'), bevel=0.018)
        _gable_roof(k, f'palace_wing_roof_{s}', 0.94, 1.12, z + 2.98, z + 2.24,
                    theme, cx=s * 1.62, cy=-0.12)
        for x in (-0.4, 0.4):
            k.window(f'wing_win_{s}_{x}', s * 1.62 + x, 0.79,
                     z + 1.22, 0.36, 0.6, arch=True)
    # Central range: wide hipped main roof with a lower second roof layer.
    k.box('palace_centre', (2.14, 3.12, 2.62), (0, 0.32, z + 1.31),
          mat('plaster'), bevel=0.045)
    k.courses('centre_course', 1.07, 1.34, fy - 0.1,
              z + 0.3, z + 2.36, 8, mat('stone_light'))
    k.box('centre_cornice', (2.34, 3.32, 0.16), (0, 0.32, z + 2.66),
          mat('stone_white'), bevel=0.02)
    _gable_roof(k, 'palace_centre_roof', 1.46, 1.7, z + 3.38, z + 2.72,
                theme, cy=0.32)
    _hipped_roof(k, 'palace_front_roof', 1.5, 0.82, z + 2.96, z + 2.42,
                 theme, cy=1.08, ridge_fraction=0.6)
    # Landmark square tower: tall shaft, cornices, hipped cap, not a cone stack.
    k.box('palace_tower', (1.12, 1.12, 5.6), (0, -0.48, z + 2.8),
          mat('stone_white'), bevel=0.045)
    for hz in (1.3, 2.62, 5.02):
        k.box(f'tower_band_{hz}', (1.26, 1.26, 0.12),
              (0, -0.48, z + hz), theme, bevel=0.012)
    for hz in (1.98, 3.34, 4.44):
        for x in (-0.56, 0.56):
            k.window(f'tower_side_win_{hz}_{x}', x, -0.48, z + hz,
                     0.26, 0.42, arch=True, facing='side')
    k.box('tower_cornice', (1.34, 1.34, 0.14),
          (0, -0.48, z + 5.63), mat('stone_white'), bevel=0.016)
    k.box('tower_pediment', (0.92, 0.92, 0.24),
          (0, -0.48, z + 5.8), mat('stone_white'), bevel=0.014)
    _gable_roof(k, 'palace_tower_roof', 0.88, 0.88, z + 6.26, z + 5.86,
                theme, cy=-0.48)
    k.sphere('palace_finial_orb', 0.13, (0, -0.48, z + 6.35), mat('gold'), seg=12)
    # Grand portico and a continuous raised terrace with balustrades.
    k.box('palace_terrace', (4.52, 0.86, 0.18),
          (0, fy + 0.34, z + 0.09), mat('stone_light'), bevel=0.018)
    k.steps('palace_step', 0, fy + 0.78, z, 1.9, 4, 0.1, 0.24)
    _porch(k, 'palace_portico', fy - 0.04, z, 1.74, z + 1.78, theme)
    for x in (-0.8, 0.8):
        k.lathe(f'portico_column_{x}',
                [(0.1, 0), (0.1, 0.1), (0.075, 0.16),
                 (0.075, 1.52), (0.11, 1.6), (0.11, 1.7), (0, 1.7)],
                (x, fy + 0.62, z + 0.08), mat('stone_white'), seg=14)
    k.door('palace_door', 0, fy + 0.02, z + 0.08, 0.88, 1.6,
           arch=True, panel=mat('wood'))
    for x in (-0.78, 0.78):
        k.window(f'centre_window_{x}', x, fy + 0.02, z + 1.96,
                 0.4, 0.66, arch=True)
    k.window('tower_window', 0, 0.1, z + 4.86, 0.36, 0.5, arch=True)
    k.window('tower_window_low', 0, 0.1, z + 3.4, 0.36, 0.5, arch=True)
    for s in (-1, 1):
        k.balcony(f'palace_balcony_{s}', s * 1.62, 0.79, z + 1.42,
                  width=1.02, material_=mat('stone_white'))
        # Terrace balustrade flanking the central staircase.
        y = fy + 0.64
        x0, x1 = (1.02 if s > 0 else -2.16), (2.16 if s > 0 else -1.02)
        k.box(f'terrace_rail_{s}', (x1 - x0, 0.1, 0.1),
              ((x0 + x1) / 2, y, z + 0.55), mat('stone_white'), bevel=0.01)
        for i in range(5):
            bx = x0 + (x1 - x0) * (i + 0.5) / 5
            k.cyl(f'terrace_baluster_{s}_{i}', 0.036, 0.38,
                  (bx, y, z + 0.34), mat('stone_white'), seg=8)
        k.bush(f'palace_bush_{s}', s * 2.14, fy + 0.72, z, 0.22)


def _subject_motif(k, subject, stage, z, fy, theme):
    """Readable discipline architecture on the +Y front, scaled by stage."""
    s = [0.42, 0.55, 0.68, 0.82, 1.0][stage]
    y = fy + [0.32, 0.45, 0.55, 0.68, 0.78][stage]
    cream = mat('cream')
    gold = mat('gold')
    if subject == 'chinese':
        base = z + 0.92 + 0.52 * s
        for tier in range(3):
            eave = base + tier * 0.62 * s
            w = (2.1 - tier * 0.42) * s
            k.box(f'cn_eave_{tier}', (w, 0.2, 0.14), (0, y, eave),
                  theme, rot=(-12, 0, 0), bevel=0.012)
            for side in (-1, 1):
                k.box(f'cn_tip_{tier}_{side}', (0.3 * s, 0.15, 0.12),
                      (side * (w / 2 - 0.04), y + 0.05, eave + 0.11),
                      theme, rot=(0, 0, side * 18), bevel=0.009)
            for x in (-w * 0.25, w * 0.25):
                k.cyl(f'cn_post_{tier}_{x}', 0.035 * s, 0.38 * s,
                      (x, y - 0.02, eave - 0.22 * s), mat('wood'), seg=8)
    elif subject == 'mathematics':
        base = z + 1.32 + 0.55 * s
        k.cyl('math_drum', 0.54 * s, 0.24 * s, (0, y, base), cream, seg=20)
        k.sphere('math_dome', 0.52 * s, (0, y, base + 0.2 * s), theme, seg=18)
        k.cone('math_dome_cap', 0.14 * s, 0.32 * s,
               (0, y, base + 0.72 * s), theme, seg=12)
        k.cyl('math_compass_ring', 0.67 * s, 0.045, (0, y + 0.12, base + 0.56 * s),
              gold, seg=20, rot=(74, 0, 0))
        for side in (-1, 1):
            _beam(k, f'math_needle_{side}', (0, y + 0.16, base + 0.1 * s),
                  (side * 0.42 * s, y + 0.16, base + 0.62 * s), 0.026, gold, seg=6)
    elif subject == 'english':
        base = z + 1.24 + 0.6 * s
        k.box('clock_belfry', (0.86 * s, 0.56 * s, 0.92 * s),
              (0, y, base), cream, bevel=0.02)
        _arched_opening(k, 'belfry_arch', 0, y + 0.3 * s,
                        base + 0.12 * s, 0.56 * s, 0.58 * s, theme, 0.08)
        k.cyl('clock_face', 0.26 * s, 0.07, (0, y + 0.32 * s, base + 0.3 * s),
              cream, seg=16, rot=(90, 0, 0))
        for a in (0, 90, 180, 270):
            rad = math.radians(a)
            k.box(f'clock_mark_{a}', (0.04 * s, 0.03, 0.1 * s),
                  (math.sin(rad) * 0.17 * s, y + 0.37 * s,
                   base + 0.3 * s + math.cos(rad) * 0.17 * s), theme, bevel=0.004)
        _beam(k, 'clock_hand_hour', (0, y + 0.4 * s, base + 0.3 * s),
              (0.13 * s, y + 0.4 * s, base + 0.3 * s), 0.018, theme, seg=6)
        _beam(k, 'clock_hand_minute', (0, y + 0.4 * s, base + 0.3 * s),
              (0, y + 0.4 * s, base + 0.45 * s), 0.018, theme, seg=6)
        k.cone('belfry_spire', 0.62 * s, 0.86 * s,
               (0, y, base + 1.34 * s), theme, seg=4)
    elif subject == 'ethics_law':
        base = z + 0.66 + 0.28 * s
        k.box('law_podium', (1.9 * s, 0.3, 0.16), (0, y, base), cream, bevel=0.014)
        for x in (-0.58 * s, 0.58 * s):
            k.lathe(f'law_column_{x}',
                    [(0.09 * s, 0), (0.09 * s, 0.08),
                     (0.065 * s, 0.14), (0.065 * s, 1.08 * s),
                     (0.095 * s, 1.15 * s), (0, 1.18 * s)],
                    (x, y, base + 0.08), cream, seg=12)
            k.box(f'law_capital_{x}', (0.24 * s, 0.24 * s, 0.08),
                  (x, y, base + 0.08 + 1.18 * s), gold, bevel=0.008)
        k.box('law_pediment', (1.66 * s, 0.12, 0.24),
              (0, y, base + 0.08 + 1.34 * s), theme, bevel=0.012)
        k.cyl('balance_post', 0.045, 0.62 * s,
              (0, y + 0.24, base + 0.08 + 1.68 * s), gold, seg=10)
        k.box('balance_beam', (1.5 * s, 0.09, 0.07),
              (0, y + 0.24, base + 0.08 + 1.98 * s), gold, bevel=0.008)
        for side in (-1, 1):
            x = side * 0.7 * s
            _beam(k, f'balance_chain_{side}', (x, y + 0.24, base + 1.95 * s),
                  (x, y + 0.24, base + 1.62 * s), 0.014, gold, seg=4)
            k.cyl(f'balance_pan_{side}', 0.19 * s, 0.05,
                  (x, y + 0.24, base + 1.58 * s), gold, seg=12)
    elif subject == 'art':
        base = z + 0.78 + 0.35 * s
        for side in (-1, 1):
            _beam(k, f'art_leg_{side}', (side * 0.5 * s, y, base),
                  (side * 0.13 * s, y, base + 1.55 * s), 0.04, mat('wood'))
        _beam(k, 'art_crossbar', (-0.36 * s, y, base + 0.55 * s),
              (0.36 * s, y, base + 0.55 * s), 0.03, mat('wood'))
        k.box('art_canvas', (1.0 * s, 0.09, 0.82 * s),
              (0, y + 0.06, base + 1.03 * s), cream, bevel=0.014)
        k.box('art_canvas_mark', (0.62 * s, 0.05, 0.48 * s),
              (-0.1 * s, y + 0.12, base + 1.0 * s), theme, bevel=0.01)
        k.cyl('art_palette', 0.31 * s, 0.06,
              (0.42 * s, y + 0.2, base + 0.34 * s), theme, seg=14, rot=(90, 0, 0))
        for i in range(5):
            a = math.tau * i / 5
            k.sphere(f'art_paint_{i}', 0.045 * s,
                     (0.42 * s + math.cos(a) * 0.2 * s, y + 0.24,
                      base + 0.34 * s + math.sin(a) * 0.2 * s),
                     mat('gold') if i % 2 else mat('blossom'), seg=8)
    elif subject == 'pe_health':
        base = z + 0.64 + 0.2 * s
        k.box('stadium_base', (2.1 * s, 0.36, 0.14), (0, y, base), cream, bevel=0.014)
        _arch(k, 'stadium_arch', 0, y + 0.05, base + 0.08,
              0.82 * s, 0.82 * s, 0.065, theme, seg=12)
        for side in (-1, 1):
            k.box(f'stadium_stand_{side}', (0.52 * s, 0.3, 0.36 * s),
                  (side * 0.92 * s, y + 0.04, base + 0.28 * s),
                  mat('stone_white'), bevel=0.012)
        k.sphere('stadium_ball', 0.24 * s,
                 (0, y + 0.24, base + 1.85 * s), cream, seg=14)
        for a in (0, 60, 120):
            rad = math.radians(a)
            k.cyl(f'ball_seam_{a}', 0.245 * s, 0.025,
                  (0, y + 0.24, base + 1.85 * s), theme, seg=14,
                  rot=(90, 0, a))
    elif subject == 'personal_social':
        base = z + 1.32 + 0.55 * s
        k.box('civic_portico_base', (1.8 * s, 0.3, 0.16), (0, y, base - 0.62 * s),
              cream, bevel=0.012)
        for x in (-0.62 * s, 0.62 * s):
            k.cyl(f'civic_column_{x}', 0.07 * s, 1.06 * s,
                  (x, y, base - 0.1 * s), cream, seg=10)
        k.box('civic_pediment', (1.72 * s, 0.16, 0.18),
              (0, y, base + 0.5 * s), theme, bevel=0.012)
        k.sphere('social_globe', 0.46 * s, (0, y + 0.24, base + 1.2 * s),
                 mat('water'), seg=18)
        k.cyl('globe_ring', 0.62 * s, 0.04,
              (0, y + 0.24, base + 1.2 * s), gold, seg=20, rot=(72, 0, 18))
        for side in (-1, 1):
            k.sphere(f'globe_people_{side}', 0.09 * s,
                     (side * 0.36 * s, y + 0.66 * s, base + 1.46 * s),
                     mat('blossom'), seg=10)
    elif subject == 'information_technology':
        base = z + 1.18 + 0.55 * s
        k.box('it_console', (1.5 * s, 0.4, 0.22),
              (0, y + 0.1, z + 0.62), mat('stone_white'), bevel=0.014)
        k.box('it_monitor', (1.34 * s, 0.1, 0.82 * s),
              (0, y + 0.26, z + 1.18 + 0.18 * s), theme, bevel=0.012)
        for i in range(3):
            k.box(f'it_code_{i}', ((0.66 - i * 0.16) * s, 0.04, 0.045),
                  (-0.16 * s, y + 0.32, z + 1.32 + 0.18 * s - i * 0.16 * s),
                  gold, bevel=0.004)
        k.cyl('it_drum', 0.52 * s, 0.2 * s, (0, y, base), cream, seg=18)
        k.sphere('it_dome', 0.5 * s, (0, y, base + 0.16 * s), theme, seg=18)
        k.cyl('it_dome_slot', 0.1 * s, 0.44 * s,
              (0, y, base + 0.54 * s), mat('stone_white'), seg=10, rot=(0, 28, 0))
        k.cone('it_antenna', 0.08 * s, 0.36 * s,
               (0, y, base + 0.96 * s), gold, seg=8)


def lv(k, stage, subject):
    z = _z(stage)
    fy = _front(stage)
    pw, pd = _plot(stage)
    theme = mat(subject)
    base_plinth(k, pw, pd, z, mat('stone'))
    k.box('entry_path', (0.86 + 0.1 * stage, 1.2 + 0.12 * stage, 0.055),
          (0, fy + 0.64, z + 0.03), mat('stone_light'), bevel=0.012)
    if stage == 0:
        _stage1_cottage(k, subject, z, fy, theme)
    elif stage == 1:
        _stage2_house(k, subject, z, fy, theme)
    elif stage == 2:
        _stage3_academy(k, subject, z, fy, theme)
    elif stage == 3:
        _stage4_castle(k, subject, z, fy, theme)
    else:
        _stage5_palace(k, subject, z, fy, theme)
    _subject_motif(k, subject, stage, z, fy, theme)


STAGES = [lambda k, subject, idx=idx: lv(k, idx, subject) for idx in range(5)]
SUBJECTS = list(ROOF)


def build(subject, stage):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    k = Kit()
    STAGES[stage](k, subject)
    objs = k.build(f'{subject}-lv{stage + 1}')
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = os.path.join(OUT, f'{subject}-lv{stage + 1}.glb')
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True,
        export_apply=False, export_materials='EXPORT', export_yup=True,
    )
    tris = sum(len(o.data.polygons) for o in objs)
    return path, len(objs), tris




def render_comparison_sheet():
    """Fixed 3/4 front camera comparison sheet for the Chinese growth stages."""
    from mathutils import Vector

    renders = os.path.join(
        ROOT, 'docs/knowledge-castle-review/round2/chinese-v5',
    )
    os.makedirs(renders, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.render.resolution_x = 720
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.world.color = (0.52, 0.61, 0.7)
    for stage in range(5):
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        for c in list(bpy.data.collections):
            bpy.data.collections.remove(c)
        data = bpy.data.lights.new('comparison_key', 'AREA')
        data.energy = 1100
        data.shape = 'DISK'
        data.size = 7
        lamp = bpy.data.objects.new('comparison_key', data)
        scene.collection.objects.link(lamp)
        lamp.location = (5, -5, 8)
        lamp.rotation_euler = (Vector((0, 0, 2)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
        cam_data = bpy.data.cameras.new('comparison_camera')
        cam = bpy.data.objects.new('comparison_camera', cam_data)
        scene.collection.objects.link(cam)
        cam.location = (6.2, 7.8, 6.0)
        cam.rotation_euler = (Vector((0, 0, 1.6)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = 11.0
        scene.camera = cam
        k = Kit()
        STAGES[stage](k, 'chinese')
        k.build(f'chinese-lv{stage + 1}')
        scene.render.filepath = os.path.join(renders, f'chinese-lv{stage + 1}.png')
        bpy.ops.render.render(write_still=True)
    print({'sheet': renders, 'images': 5})
if __name__ == '__main__':
    mk.reset_scene()
    report = []
    for subject in SUBJECTS:
        for stage in range(5):
            report.append(build(subject, stage))
    for path, n, tris in report:
        print(f'{os.path.basename(path):34s} meshes={n:2d} faces={tris}')
    print({'glbs': len(report), 'out': OUT})
    render_comparison_sheet()
