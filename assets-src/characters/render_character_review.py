"""Render mobile review sheets. Optional default hair+outfits are passed as a .blend file.
blender -b CHARACTER_FILE.blend -t 6 --python render_character_review.py -- OUT_DIR [GARMENT_BLEND]
"""
import bpy,math,sys
from pathlib import Path
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0]);out.mkdir(parents=True,exist_ok=True)
garmentfile=args[1] if len(args)>1 else None
bpy.context.scene.render.engine='CYCLES'
s=bpy.context.scene;s.cycles.samples=32;s.cycles.use_denoising=False
s.render.resolution_x=390;s.render.resolution_y=844;s.render.resolution_percentage=100
s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=93
s.render.film_transparent=False;s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast'
s.world=bpy.data.worlds.new('Studio World');s.world.use_nodes=True
s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.19,.26,.33,1)
s.world.node_tree.nodes.get('Background').inputs[1].default_value=.22

def mat(name,c,rough=.7):
    m=bpy.data.materials.new(name);m.use_nodes=True
    n=m.node_tree.nodes.get('Principled BSDF');n.inputs['Base Color'].default_value=(*c,1);n.inputs['Roughness'].default_value=rough
    return m
studio=mat('Review - ink blue',(.065,.092,.114))
ink=mat('Review - type',(.73,.82,.86)); ink_n=ink.node_tree.nodes.get('Principled BSDF');ink_n.inputs['Emission Color'].default_value=(.68,.74,.78,1);ink_n.inputs['Emission Strength'].default_value=.51
aqua=mat('Review - accent',(.2,.52,.57));an=aqua.node_tree.nodes.get('Principled BSDF');an.inputs['Emission Color'].default_value=(.11,.31,.36,1);an.inputs['Emission Strength'].default_value=.45
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.013));bpy.context.object.data.materials.append(studio)
def light(name,loc,at,c,power,size):
    d=bpy.data.lights.new(name,'AREA');obj=bpy.data.objects.new(name,d);s.collection.objects.link(obj)
    obj.location=loc;obj.rotation_euler=(Vector(at)-obj.location).to_track_quat('-Z','Y').to_euler()
    d.color=c;d.energy=power;d.shape='DISK';d.size=size
light('Softbox warm key',(-2.7,-2.0,3.4),(0,0,1.3),(1,.94,.85),208,1.5)
light('Silver bounce', (2.,-2.0,1.8),(0,0,1.1),(.78,.89,1),45,2.4)
light('Window rim',(1.,1.3,2.7),(0,0,1.3),(.78,.87,1),175,1.2)
light('Portrait catchlight',(-.27,-1.6,1.94),(0,0,1.57),(1,.96,.93),13,.4)

def camera(loc,at,ortho):
    d=bpy.data.cameras.new('Review camera');d.type='ORTHO';d.ortho_scale=ortho;d.clip_start=.004
    ob=bpy.data.objects.new('Review camera',d);s.collection.objects.link(ob)
    ob.location=loc;ob.rotation_euler=(Vector(at)-ob.location).to_track_quat('-Z','Y').to_euler();s.camera=ob
    return ob
typefaces={}
for key,f in [('regular','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),('bold','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')]:
    if Path(f).is_file(): typefaces[key]=bpy.data.fonts.load(f)
def label(cam,txt,x,y,size,weight='regular',color=ink):
    f=bpy.data.curves.new('Review label','FONT');f.body=txt;f.size=size;f.space_character=1.19
    if weight in typefaces:f.font=typefaces[weight]
    ob=bpy.data.objects.new('Review label',f);s.collection.objects.link(ob);ob.parent=cam;ob.location=(x,y,-.014);ob.data.materials.append(color)
    return ob

def top_note(i,person,subtitle,cam):
    # Camera ortho_scale is its image's longest dimension (portrait height).
    hh=cam.data.ortho_scale/2; ww=hh*390/844
    l1=label(cam,'C O M P A N I O N   /   C H A R A C T E R S',-ww*.84,hh*.865,hh*.039,'regular',aqua)
    l2=label(cam,person.upper(),-ww*.84,hh*.768,hh*.095,'bold')
    l3=label(cam,subtitle,-ww*.84,-hh*.83,hh*.043,'regular')
    l4=label(cam,f'390 × 844   /   {i:02}   /   BLENDER 4.3',-ww*.84,-hh*.905,hh*.032,'regular',aqua)
    m=bpy.data.meshes.new('Review plate mesh');p=bpy.data.objects.new('Review inset',m);s.collection.objects.link(p);p.parent=cam
    m.from_pydata([(-ww,-hh,-.016),(ww,-hh,-.016),(ww,-hh*.736,-.016),(-ww,-hh*.736,-.016)],[],[(0,1,2,3)])
    plate=bpy.data.materials.get('Review - footer')
    if not plate:
        plate=mat('Review - footer',(.018,.029,.041));base=plate.node_tree.nodes.get('Principled BSDF')
        base.inputs['Emission Color'].default_value=(.018,.029,.041,1);base.inputs['Emission Strength'].default_value=.40
    p.data.materials.append(plate)
    return l1,l2,l3,l4,p

pieces=[]
if garmentfile and Path(garmentfile).exists():
    # Parent integration output can pass 'rig plus outfit names' as actual geometry.
    import os
    requested=os.getenv('CHAR_REVIEW_OBJECTS','').split(',')
    with bpy.data.libraries.load(str(Path(garmentfile).resolve()),link=False) as (f,t):
        choices=requested if any(requested) else [n for n in f.objects if ('Review_Default' in n)]
        t.objects=[n for n in choices if n in f.objects]
    rig=bpy.data.objects['CompanionRig']
    for o in t.objects:
        if not o:continue
        s.collection.objects.link(o);o.parent=rig
        for md in o.modifiers:
            if md.type=='ARMATURE':md.object=rig
        pieces.append(o)
for n in ('Female','Male'):
    ob=bpy.data.objects[n+'_Body']
    arr=[o for o in bpy.data.objects if o.type=='MESH' and o.name.split('_')[0] in ('Female','Male')]
    for o in arr:o.hide_render=not o.name.startswith(n+'_') or bool(pieces and o.name.endswith('_Body'))
    code='F' if n=='Female' else 'M'
    for o in pieces:o.hide_render=not any(o.name.startswith(p+'_'+code+'_') for p in ('Skin','Outfit','Hair'))
    # Unused appended armatures are dependencies; the render links all pieces to the canonical rig.
    # Full-body sheets are only produced with garment+hair links.
    variants=[('face',(0.49,-3.8,1.757),(0,-.022,1.62),.56,'FACE / THREE QUARTER')]
    if pieces:variants=[('front',(0,-4,1.04),(0,0,.91),2.64,'FRONT / BIND REST'),('side',(4,0,1.04),(0,0,.91),2.64,'RIGHT / BIND REST')]+variants
    for v,(mode,loc,at,view,sub) in enumerate(variants,1):
        if n=='Female':
            for o in pieces:
                if o.name=='Hair_F_Tied':o.hide_render=mode!='face'
                if o.name=='Hair_F_Bob':o.hide_render=mode=='face'
        cam=camera(loc,at,view);tt=top_note(v,n,sub,cam)
        s.render.filepath=str(out/f'character-{n.lower()}-{mode}.jpg');bpy.ops.render.render(write_still=True)
        for t in tt:bpy.data.objects.remove(t,do_unlink=True)
