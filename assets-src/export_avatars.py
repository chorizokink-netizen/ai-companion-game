"""Exports fitted runtime characters and wardrobe plus inspectable studio renders."""
import bpy, sys, os, math, json, glob, pathlib
from mathutils import Vector
from math import radians
args=sys.argv[sys.argv.index('--')+1:]
out,review=args[:2]
os.makedirs(out,exist_ok=True)
os.makedirs(review,exist_ok=True)
MODELS=('home','sweater','formal','sport')
HAIRS=('Crop','Sweep','Bob','Tied')
scene=bpy.context.scene
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from animate_companion import install
def sel(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.hide_set(False);o.select_set(True)
def export(name,objects,with_animation):
    sel(objects)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out,name+'.glb'),export_format='GLB',use_selection=True,
        export_animations=with_animation,export_animation_mode='NLA_TRACKS',export_force_sampling=True,
        export_anim_slide_to_zero=True,export_frame_range=False,export_anim_single_armature=False,
        export_skins=True,export_morph=True,export_morph_normal=True,export_all_influences=False,
        export_texcoords=True,export_extras=True,export_vertex_color='ACTIVE')
def point(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def mat(name,color,rough):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough
    return m
def studio():
    for o in list(scene.objects):
        if o.type in {'LIGHT','CAMERA'}:o.hide_render=True
    if not scene.world:scene.world=bpy.data.worlds.new('Studio')
    scene.world.use_nodes=True;n=scene.world.node_tree.nodes.get('Background')
    n.inputs['Color'].default_value=(.24,.31,.36,1);n.inputs['Strength'].default_value=.31
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.013))
    floor=bpy.context.object;floor.name='Studio_Cyclorama';floor.data.materials.append(mat('Studio Slate',(.065,.092,.102),.85))
    def light(name,pos,power,color,size):
        l=bpy.data.lights.new(name,'AREA');l.energy=power;l.color=color;l.shape='DISK';l.size=size
        o=bpy.data.objects.new(name,l);scene.collection.objects.link(o);o.location=pos;point(o,(0,0,1.10))
    light('Studio Softbox',(-2,-3.0,3.8),440,(1,.89,.76),3.7)
    light('Studio Front Fill',(2.4,-3.2,2.4),165,(.74,.86,1),2.6)
    light('Studio Back Strip',(1.4,1.8,3.0),420,(1,.81,.62),2.1)
    c=bpy.data.cameras.new('Studio Camera');o=bpy.data.objects.new('Studio Camera',c);scene.collection.objects.link(o);scene.camera=o
    scene.render.engine='CYCLES';scene.cycles.samples=16;scene.cycles.use_denoising=False
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=93
    scene.render.resolution_x=390;scene.render.resolution_y=844;scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX'
    scene.cycles.adaptive_threshold=.055
    scene.view_layers[0].use_pass_diffuse_color=True
    scene.use_nodes=True
    nt=scene.node_tree;nt.nodes.clear()
    r=nt.nodes.new('CompositorNodeRLayers')
    d=nt.nodes.new('CompositorNodeBilateralblur');d.iterations=2;d.sigma_space=1.1;d.sigma_color=.075
    nt.links.new(r.outputs['Image'],d.inputs['Image'])
    nt.links.new(r.outputs['DiffCol'],d.inputs['Determinator'])
    nt.links.new(d.outputs['Image'],nt.nodes.new('CompositorNodeComposite').inputs['Image'])
    return o
def tri(o):
    o.data.calc_loop_triangles();return len(o.data.loop_triangles)
def actor_meshes(rig,body):
    return [ob for ob in scene.objects if ob.type=='MESH' and not ob.name.startswith(('Outfit_','Hair_','Studio_')) and (
        ob==body or ob.name.startswith(body.name.split('_')[0]+'_') and (ob.parent==rig or any(m.type=='ARMATURE' and m.object==rig for m in ob.modifiers)))]
report={}
actors={}
for g,body_name in [('F','Female_Body'),('M','Male_Body')]:
    body=bpy.data.objects[body_name];rig=next(m.object for m in body.modifiers if m.type=='ARMATURE')
    accessories=[o for o in actor_meshes(rig,body) if o!=body]
    garments=[bpy.data.objects['Outfit_'+g+'_'+m] for m in MODELS]
    hairs=[bpy.data.objects['Hair_'+g+'_'+h] for h in HAIRS]
    skins=[bpy.data.objects['Skin_'+g+'_'+m] for m in MODELS]
    actors[g]=(rig,accessories,garments,hairs,skins)
    body.name='Source_'+body_name
    body.hide_render=True
owners=list(dict.fromkeys(o.data.shape_keys for _,extras,_,_,skins in actors.values()
                         for o in [*extras,skins[0]] if o.data.shape_keys))
render_only='--render-only' in args
quick='--quick' in args
static_only='--static-only' in args
actors_only='--actors-only' in args
if not (render_only or static_only):install(rig,owners)
for g,(rig,accessories,garments,hairs,skins) in actors.items():
    defaultHair=2 if g=='F' else 0
    sex='woman' if g=='F' else 'man'
    if not render_only:
        orig=skins[0].name
        skins[0].name='Female_Body' if g=='F' else 'Male_Body'
        if not static_only:export(sex,[rig,*accessories,skins[0],garments[0],hairs[defaultHair]],True)
        skins[0].name=orig
        if not actors_only:export('hair-'+sex,[rig,*hairs],False)
        for i,style in enumerate(MODELS):
            if not actors_only:export('outfit-'+sex+'-'+style,[rig,garments[i],skins[i]],False)
    subtotals={'accessories':sum(tri(o) for o in accessories),
               'outfits':{o.name:tri(o)+tri(skins[i]) for i,o in enumerate(garments)},
               'hair':{o.name:tri(o) for o in hairs}}
    subtotals['maxActive']=subtotals['accessories']+max(subtotals['outfits'].values())+max(subtotals['hair'].values())
    report[g]=subtotals
with open(os.path.join(out,'avatar-metrics.json'),'w') as f:json.dump(report,f,indent=2)
if '--skip-render' in args:sys.exit(0)
if not render_only:bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out,'avatars.blend'),compress=True)
cam=studio()
if quick:scene.cycles.samples=6
for g,(rig,base,garments,hairs,skins) in actors.items():
    for other in actors.values():
        for o in (*other[1],*other[2],*other[3],*other[4]):o.hide_render=True
    if rig.animation_data:
        rig.animation_data.action=None
        for t in rig.animation_data.nla_tracks:t.mute=True
    for p in rig.pose.bones:p.matrix_basis.identity()
    scene.frame_set(1)
    for o in base:o.hide_render=False
    for idx,(garment,hair) in enumerate(zip(garments,hairs)):
        for o in (*garments,*hairs,*skins):o.hide_render=o not in (garment,hair,skins[idx])
        cam.location=(1.74,-5.45,1.73);point(cam,(-.04,0,.91));cam.data.type='ORTHO';cam.data.ortho_scale=2.63
        scene.render.filepath=os.path.join(review,f'wardrobe-{g.lower()}-{MODELS[idx]}.jpg')
        bpy.ops.render.render(write_still=True)
        if quick:continue
        cam.location=(1.27,-3.6,1.87);point(cam,(0,0,1.63));cam.data.ortho_scale=.55
        scene.render.filepath=os.path.join(review,f'hair-{g.lower()}-{HAIRS[idx].lower()}.jpg')
        bpy.ops.render.render(write_still=True)
