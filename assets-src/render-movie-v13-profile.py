"""Orthographic review of the seated profile, using the original sofa and game meshes.

Supply a directory with uncompressed outfit-{woman,man}-home-review.glb and
hair-{woman,man}-review.glb (motion/result are authored and rendered in Blender).

  blender -b assets-src/characters/humanoid.blend -t 4 \
      --python assets-src/render-movie-v13-profile.py -- /tmp/movie-v13 woman /tmp/profile
"""
import sys
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Matrix, Vector

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from importlib.util import spec_from_file_location,module_from_spec

def read(name):
    spec=spec_from_file_location(name,HERE/(name+'.py'))
    module=module_from_spec(spec);spec.loader.exec_module(module)
    return module

def matte(name,color,rough=.86):
    m=bpy.data.materials.new(name);m.diffuse_color=(*color,1)
    m.use_nodes=True;m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*color,1)
    m.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value=rough
    return m

def pigment(o,mat):
    o.data.materials.clear();o.data.materials.append(mat)
    for face in o.data.polygons:face.material_index=0

def import_meshes(path):
    existing=set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(path),merge_vertices=True)
    return [o for o in bpy.context.scene.objects if o not in existing]

def keep_and_bind(objects,names,rig):
    keep=[]
    for o in objects:
        if o.name not in names:
            o.hide_render=True
            continue
        keep.append(o)
        world=o.matrix_world.copy()
        o.parent=None;o.matrix_world=world
        for mod in o.modifiers:
            if mod.type=='ARMATURE':mod.object=rig
    return keep

def label(text,position,size,material,align='CENTER'):
    curve=bpy.data.curves.new('Review '+text,'FONT');curve.body=text;curve.size=size
    curve.align_x=align;curve.extrude=0
    o=bpy.data.objects.new('Review '+text,curve);bpy.context.collection.objects.link(o)
    o.location=position;o.rotation_euler.x=math.pi/2
    o.data.materials.append(material)

def line(points,material,r=.003):
    data=bpy.data.curves.new('Dimension line','CURVE');data.dimensions='3D';data.bevel_depth=r
    s=data.splines.new('POLY');s.points.add(len(points)-1)
    for p,v in zip(s.points,points):p.co=(*v,1)
    o=bpy.data.objects.new('Dimension line',data);bpy.context.collection.objects.link(o);o.data.materials.append(material)

def render(raw,gender,out):
    motion=read('movie-seat-v13'); props=read('movie-props-v13')
    arm=bpy.data.objects['CompanionRig']
    gender_label='Female' if gender=='woman' else 'Male'
    for o in bpy.context.scene.objects:
        if o.type=='MESH':o.hide_render=o.name not in (gender_label+'_Eyes',gender_label+'_Brows',gender_label+'_Lashes')
    cloth=import_meshes(raw/f'outfit-{gender}-home-review.glb')
    hair=import_meshes(raw/f'hair-{gender}-review.glb')
    key='F' if gender=='woman' else 'M'
    shirt=matte('Diagnostic cotton',(.33,.187,.136) if key=='F' else (.169,.247,.245))
    skin=matte('Diagnostic skin',(.56,.375,.270),.76)
    hair_color=matte('Diagnostic hair',(.081,.037,.020) if key=='F' else (.028,.020,.013))
    selected=keep_and_bind(cloth,{f'Outfit_{key}_home',f'Skin_{key}_home'},arm)
    selected+=keep_and_bind(hair,{f'Hair_{key}_'+('Bob' if key=='F' else 'Crop')},arm)
    for o in selected:pigment(o,skin if o.name.startswith('Skin') else hair_color if o.name.startswith('Hair') else shirt)
    rg=motion.v10.Rig(arm);arm.animation_data_clear()
    sockets,_=motion.sofa_movie(rg,.18*5.8,5.8,gender=='man')
    ang=motion.hip_angle(rg)
    rg.bake_frame(1,{})
    bpy.context.scene.frame_set(1)
    old=set(bpy.context.scene.objects);props.movie(gender)
    bowl=bpy.data.objects['MovieBowl'];bowl.location,bowl.rotation_mode=sockets['MovieBowl'][0],'QUATERNION'
    bowl.rotation_quaternion=sockets['MovieBowl'][1]
    bpy.context.view_layer.update()
    roots=[o for o in bpy.context.scene.objects if o not in old and o.parent is None]
    trans=Matrix.Translation(Vector((motion.ANCHOR[0],-.840,.008))) @ Matrix.Rotation(math.pi/2,4,'Z')
    for o in [*roots,arm,*selected]:
        if o.parent is None:o.matrix_world=trans@o.matrix_world
    # Hide the near arm in this orthographic cutaway only. Keep the actual
    # central cushion/depth and retain the far half of the same original sofa.
    with bpy.data.libraries.load(str(HERE/'room.blend'),link=False) as (_,library):
        library.objects=['Sofa']
    sofa=library.objects[0];bpy.context.collection.objects.link(sofa)
    bm=bmesh.new();bm.from_mesh(sofa.data)
    bmesh.ops.bisect_plane(bm,geom=[*bm.verts,*bm.edges,*bm.faces],dist=.0001,
        plane_co=(0,-1.194,0),plane_no=(0,1,0),clear_inner=True)
    bm.to_mesh(sofa.data);bm.free()
    sofa_gray=matte('Rust cutaway upholstery',(.18,.072,.045))
    pigment(sofa,sofa_gray)
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.008))
    pigment(bpy.context.object,matte('Studio floor',(.31,.28,.238)))
    text=matte('Dimension ink',(.012,.019,.018))
    nodes=text.node_tree.nodes; emission=nodes.new('ShaderNodeEmission')
    emission.inputs['Color'].default_value=(.014,.021,.020,1)
    text.node_tree.links.new(emission.outputs[0],nodes.get('Material Output').inputs['Surface'])
    dim=text.copy(); dim.name='Light dimension ink'
    next(n for n in dim.node_tree.nodes if n.type=='EMISSION').inputs['Color'].default_value=(.62,.65,.56,1)
    y=-1.24
    label('CINEMA / SEAT PROFILE',(-2.39,y,1.64),.034,text)
    label(('MIRA' if key=='F' else 'MARKO')+'  /  '+f'HIP ANGLE {ang:.0f}°',(-2.39,y,1.56),.028,text)
    # A separate overlay shows measured full cushion bounding depth.
    for x in (motion.SOFA_BACK,motion.SOFA_FRONT,motion.ANCHOR[0]):
        line([(x,y,.230),(x,y,.263 if x==motion.ANCHOR[0] else .280)],dim,.0018)
    line([(motion.SOFA_BACK,y,.247),(motion.SOFA_FRONT,y,.247)],dim,.0016)
    label('690 mm CUSHION',(-2.47,y,.184),.032,dim)
    cam_data=bpy.data.cameras.new('Orthographic sofa review');cam=bpy.data.objects.new('Orthographic sofa review',cam_data)
    bpy.context.collection.objects.link(cam);cam.location=(-2.29,-4.40,.815)
    cam.rotation_euler=(math.pi/2,0,0)
    cam.data.type='ORTHO';cam.data.ortho_scale=2.47
    sc=bpy.context.scene;sc.camera=cam
    sc.world=bpy.data.worlds.new('Studio fill'); sc.world.color=(.22,.22,.22)
    sc.world.use_nodes=True; sc.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.60,.55,.49,1)
    sc.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.60
    for name,pos,power,diam in [('Large softbox',(-1.3,-3.1,3.8),440,3.5),('Fill',(-3.2,.7,2.4),180,2.8)]:
        l=bpy.data.lights.new(name,'AREA');l.energy=power;l.shape='DISK';l.size=diam
        o=bpy.data.objects.new(name,l);bpy.context.collection.objects.link(o);o.location=pos
        o.rotation_euler=(Vector((-2.42,-.84,.62))-o.location).to_track_quat('-Z','Y').to_euler()
    sc.render.engine='CYCLES';sc.cycles.samples=28;sc.cycles.use_denoising=False
    sc.view_settings.view_transform='AgX';sc.render.resolution_x=390;sc.render.resolution_y=844;sc.render.resolution_percentage=100
    out.mkdir(parents=True,exist_ok=True)
    sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=93
    sc.render.filepath=str(out/f'movie-{gender}-blender-profile.jpg')
    bpy.ops.render.render(write_still=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    render(Path(args[0]),args[1],Path(args[2]))
