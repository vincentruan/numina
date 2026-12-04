"""High-quality Chinese academy growth kit: gabled timber architecture, no cone stacks."""
import math, os, sys
from mathutils import Vector
sys.path.insert(0, '/Users/vincentruan/.claude/skills/blender-modeler/scripts')
sys.path.insert(0, '/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina/frontend/apps/child/assets/castle-models')
import build_growth_kit as kit
import modelkit as mk
import bpy

OUT = '/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina/frontend/apps/child/public/models/castle/growth'
RENDERS = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../../../docs/knowledge-castle-review/round2/chinese-v3'))
os.makedirs(RENDERS, exist_ok=True)

def slope_box(k, name, a, b, width, thick, material):
    """Thick rectangular plank from point a to b, extruded along world Y."""
    ax, az = a; bx, bz = b
    length = math.hypot(bx-ax, bz-az)
    angle = math.atan2(bz-az, bx-ax)
    x = (ax+bx)/2; z=(az+bz)/2
    # Box long axis is local X; rotate around world Y so the slope lives in XZ.
    return k.box(name, (length, width, thick), (x, 0, z), material, rot=(0,-math.degrees(angle),0), bevel=0.012)

def roof_shell(k, name, hw, hd, eave, ridge, base, material, tile_mat=None, courses=5):
    """Layered gable roof: solid slopes, thick ridge, overlapping tile courses."""
    # Two thick, continuous sloping panels.
    for s in (-1,1):
        slope_box(k, f'{name}_slope_{s}', (0, ridge), (s*hw, base), hd*2+0.34, 0.16, material)
    k.box(f'{name}_ridge', (0.25, hd*2+0.5, 0.18), (0,0,ridge+0.03), material, bevel=0.025)
    # Gable triangles close the facade ends.
    for s in (-1,1):
        k.prism(f'{name}_gable_{s}', [(-hw,base),(hw,base),(0,ridge)], 0.14, (0,s*hd,0), kit.mat('cream'))
    # Fine tile relief comes from the WebGL material shader; the geometry
    # stays a pair of thick, continuous roof planes with a real ridge.

    k.box(f'{name}_eave_trim_{s}', (0.12, hd*2+0.42, 0.1), (s*(hw+0.06),0,base-0.02), kit.mat('wood'), bevel=0.012)

def wall(k, name, w, d, h, z, material, front_y):
    k.box(f'{name}_body', (w,d,h), (0,0,z+h/2), material, bevel=0.035)
    # Stone/plaster courses and raised corner timbers.
    k.courses(f'{name}_course', w/2, d/2, front_y, z+0.2, z+h-0.1, max(3,int(h/0.26)), kit.mat('stone_light'))
    for x in (-w/2,w/2):
        k.quoins(f'{name}_quoin_{x}', x, front_y, z+0.2, z+h-0.1, 0.26, kit.mat('stone_white'))
    k.box(f'{name}_cornice', (w+0.18,d+0.18,0.13), (0,0,z+h), kit.mat('stone_white'), bevel=0.015)

def garden(k, z, half, include_tree=True):
    for s in (-1,1):
        k.fence(f'garden_fence_{s}', s*half*0.62, 1.25, s*half, 1.25, z, kit.mat('wood_light'), post=0.46)
        k.bush(f'garden_bush_{s}', s*half*0.82, 0.75, z, 0.28)
        for i in range(2):
            k.flower(f'garden_flower_{s}_{i}', s*(half*0.55+i*0.28), 1.03, z, kit.mat('blossom') if i==0 else kit.mat('gold'))
    if include_tree:
        k.tree('garden_tree', half*0.92, -0.95, z, 1.65, kit.mat('leaf'), 0.52)

def shared(k, stage, front_y):
    """Facade depth that grows in five legible steps."""
    z=[0.16,0.22,0.28,0.36,0.44][stage]
    theme=kit.mat('chinese')
    k.box('entry_path', (0.9+stage*0.08, 1.5+stage*0.12, 0.06), (0, front_y+0.72, z+0.02), kit.mat('stone_light'), bevel=0.012)
    if stage>=1:
        k.finial('eave_finial_l', -1.02, front_y-0.1, z+1.55, theme)
        k.finial('eave_finial_r', 1.02, front_y-0.1, z+1.55, theme)
    if stage>=2:
        for x in (-0.7,0.7):
            k.window(f'upper_window_{x}', x, front_y+0.03, z+1.15, 0.4, 0.58, arch=True)
        k.balcony('facade_balcony', 0, front_y+0.1, z+1.0, 1.4, kit.mat('stone_white'))
    if stage>=3:
        # Distinct Chinese academy tier: a smaller upper pavilion.
        k.box('upper_pavilion', (1.65,1.4,0.9), (0,-0.2,z+2.5), kit.mat('plaster'), bevel=0.03)
        roof_shell(k, 'pavilion_roof', 1.05, 0.85, z+3.42, z+3.95, z+3.1, theme, kit.mat('brick'), 4)
        for x in (-0.85,0.85):
            k.cyl(f'pavilion_column_{x}', 0.07, 0.85, (x,0.52,z+2.14), kit.mat('wood'), seg=10)
        k.box('pavilion_plaque', (0.78,0.08,0.3), (0,0.54,z+2.62), kit.mat('gold'), bevel=0.01)
    if stage>=4:
        for x in (-1.35,1.35):
            k.box(f'buttress_{x}', (0.2,0.34,1.5), (x,front_y-0.05,z+0.8), kit.mat('stone'), bevel=0.012)
        k.courtyard('front_court', front_y+0.45, z, 1.9, 0.66, kit.mat('stone'))
    if stage>=5:
        # Grand entrance: twin columns, pediment and a second side wing.
        for x in (-0.78,0.78):
            k.lathe(f'portal_column_{x}', [(0.09,0),(0.09,0.08),(0.07,0.11),(0.07,1.3),(0.1,1.36),(0.1,1.44),(0,1.44)], (x,front_y+0.35,z+0.1), kit.mat('stone_white'), seg=14)
        k.prism('portal_pediment', [(-1.0,0),(1.0,0),(0,0.38)], 0.24, (0,front_y+0.3,z+1.58), kit.mat('stone_white'))
        k.cyl('portal_crest', 0.14, 0.08, (0,front_y+0.35,z+1.84), kit.mat('gold'), seg=14, rot=(math.pi/2,0,0))
        for s in (-1,1):
            k.box(f'side_wing_{s}', (1.15,1.75,1.55), (s*1.9,-0.25,z+0.775), kit.mat('stone_light'), bevel=0.03)
            roof_shell(k, f'wing_roof_{s}', 0.72, 1.0, z+1.65, z+2.12, z+1.55, theme, kit.mat('brick'), 3)
            k.window(f'wing_window_{s}', s*1.9, 0.66, z+0.95, 0.35, 0.48, arch=True)

def lv(k, stage):
    theme=kit.mat('chinese')
    z=[0.16,0.22,0.28,0.36,0.44][stage]
    plinth=[[2.8,2.4],[3.3,2.7],[3.8,3.1],[4.4,3.6],[5.0,4.1]][stage]
    kit.base_plinth(k, plinth[0], plinth[1], z, kit.mat('stone'))
    fy=[0.87,1.03,1.19,1.28,1.34][stage]
    if stage==0:
        wall(k,'hut',2.0,1.7,1.2,z,kit.mat('wood_light'),fy)
        roof_shell(k,'thatch',1.38,1.12,z+1.78,z+2.42,z+1.36,kit.mat('thatch'),kit.mat('thatch_dark'),6)
        k.box('chimney',(0.34,0.34,0.72),(0.62,-0.28,z+1.94),kit.mat('brick'),bevel=0.02)
        k.door('door',0,fy,z+0.06,0.62,0.96,panel=kit.mat('wood'))
        k.window('win_l',-0.62,fy,z+0.72,0.34,0.4,frame=kit.mat('wood'))
        k.window('win_r',0.62,fy,z+0.72,0.34,0.4,frame=kit.mat('wood'))
    elif stage==1:
        wall(k,'cottage',2.5,2.0,1.55,z,kit.mat('plaster'),fy)
        roof_shell(k,'tile_roof',1.62,1.32,z+2.02,z+2.72,z+1.77,theme,kit.mat('brick'),6)
        k.box('chimney',(0.36,0.36,0.85),(-0.7,-0.38,z+2.55),kit.mat('brick'),bevel=0.02)
        for x in (-0.72,0.72):
            k.cyl(f'porch_post_{x}',0.06,1.0,(x,1.48,z+0.5),kit.mat('wood'),seg=10)
        k.box('porch_roof',(1.8,0.85,0.1),(0,1.42,z+1.18),theme,rot=(0.25,0,0),bevel=0.014)
        k.door('door',0,fy,z+0.1,0.66,1.06,panel=kit.mat('wood'))
        k.window('win_l',-0.78,fy,z+0.9,0.4,0.5,frame=kit.mat('wood'))
        k.window('win_r',0.78,fy,z+0.9,0.4,0.5,frame=kit.mat('wood'))
    elif stage==2:
        wall(k,'academy',2.9,2.3,1.9,z,kit.mat('stone_light'),fy)
        roof_shell(k,'academy_roof',1.85,1.5,z+2.42,z+3.12,z+2.18,theme,kit.mat('brick'),6)
        k.door('door',0,fy,z+0.12,0.78,1.35,arch=True,panel=kit.mat('wood'))
        for x in (-0.88,0.88): k.window(f'win_{x}',x,fy,z+1.18,0.46,0.66,arch=True)
        k.cyl('badge_ring',0.28,0.08,(0,fy+0.05,z+1.86),kit.mat('gold'),seg=18,rot=(math.pi/2,0,0))
        k.cyl('badge_face',0.23,0.09,(0,fy+0.06,z+1.86),theme,seg=18,rot=(math.pi/2,0,0))
    elif stage==3:
        wall(k,'hall',3.4,2.5,2.15,z,kit.mat('stone_light'),fy)
        roof_shell(k,'hall_roof',2.15,1.7,z+2.72,z+3.56,z+2.51,theme,kit.mat('brick'),7)
        k.door('door',0,fy,z+0.14,0.84,1.5,arch=True,panel=kit.mat('wood'))
        for x in (-1.05,1.05): k.window(f'win_{x}',x,fy,z+1.32,0.48,0.72,arch=True)
        k.steps('step',0,fy,z+0.06,1.4,3,0.1,0.25)
        k.cyl('badge_ring',0.3,0.08,(0,fy+0.05,z+2.06),kit.mat('gold'),seg=18,rot=(math.pi/2,0,0))
        k.cyl('badge_face',0.25,0.09,(0,fy+0.06,z+2.06),theme,seg=18,rot=(math.pi/2,0,0))
    else:
        wall(k,'keep',3.5,2.6,2.85,z,kit.mat('stone_white'),fy)
        roof_shell(k,'keep_roof',2.25,1.8,z+3.5,z+4.35,z+3.29,theme,kit.mat('brick'),7)
        k.door('door',0,fy,z+0.14,0.92,1.65,arch=True,panel=kit.mat('wood'))
        for x in (-1.1,1.1): k.window(f'win_{x}',x,fy,z+1.55,0.5,0.75,arch=True)
        k.steps('step',0,fy,z+0.08,1.7,4,0.09,0.24)
    # Tiered academy roofs replace the repeated cone stacks entirely.
    shared(k,stage,fy)
    garden(k,z,plinth[0]/2, include_tree=stage>=1)

def scene_cam():
    sc=bpy.context.scene
    for o in list(bpy.data.objects):
        if o.type=='LIGHT': bpy.data.objects.remove(o,do_unlink=True)
    for name,loc,e,size,col in [('key',(5,-6,8),900,6,(1,0.86,0.72)),('fill',(-6,-2,6),420,7,(0.72,0.84,1)),('rim',(2,7,7),500,5,(1,0.92,0.75))]:
        d=bpy.data.lights.new(name,'AREA'); d.energy=e; d.shape='DISK'; d.size=size; d.color=col
        o=bpy.data.objects.new(name,d); sc.collection.objects.link(o); o.location=loc
        o.rotation_euler=(Vector((0,0,1.4))-o.location).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.cameras.new('cam'); obj=bpy.data.objects.new('cam',cam); sc.collection.objects.link(obj)
    obj.location=Vector((6.5,8.0,5.7)); obj.rotation_euler=(Vector((0,0,1.5))-obj.location).to_track_quat('-Z','Y').to_euler()
    cam.type='ORTHO'; cam.ortho_scale=9.4; sc.camera=obj
    sc.render.engine='CYCLES'; sc.cycles.samples=24
    sc.render.resolution_x=720; sc.render.resolution_y=720; sc.render.resolution_percentage=100
    sc.render.image_settings.file_format='PNG'; sc.world.color=(0.48,0.58,0.68)

def build_stage(stage):
    mk.reset_scene()
    k=kit.Kit()
    lv(k,stage)
    objs=k.build(f'chinese-lv{stage+1}')
    return objs

def export_stage(stage, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    path=os.path.join(OUT,f'chinese-lv{stage+1}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_materials='EXPORT', export_yup=True)
    return path

if __name__=='__main__':
    for stage in range(5):
        objs=build_stage(stage)
        scene_cam()
        bpy.context.scene.render.filepath=os.path.join(RENDERS,f'chinese-lv{stage+1}.png')
        bpy.ops.render.render(write_still=True)
        print(export_stage(stage,objs), sum(len(o.data.polygons) for o in objs))
