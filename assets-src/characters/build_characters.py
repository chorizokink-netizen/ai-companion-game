"""Rebuild shared-rest human meshes, rigs, face morphs and Blender review.
Run with: blender -b -t 6 --python build_characters.py -- INPUTS OUTPUT
INPUTS contains the original CC0 asset files listed in LICENSES.md.
"""
import bpy,json,math,sys,os
from pathlib import Path
from collections import defaultdict
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
try: src,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:][:2])
except: raise SystemExit('blender -b --python build_characters.py -- INPUTS OUTPUT')
for d in ('assets-src/characters','public/models','status/review/assets'): (out/d).mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def obj_data(p):
    verts,uv,groups=[],[],defaultdict(list); g='default'
    for l in p.read_text().splitlines():
        p=l.split()
        if not p: continue
        if p[0]=='v': verts.append(Vector(tuple(map(float,p[1:4]))))
        if p[0]=='vt': uv.append(tuple(map(float,p[1:3])))
        if p[0]=='g': g=p[1]
        if p[0]=='f': groups[g].append([tuple(int(v)-1 if v else -1 for v in x.split('/')[:2]) for x in p[1:]])
    return verts,uv,groups

def target(name):
    deltas={}
    for l in (src/(name+'.target')).read_text().splitlines():
        a=l.split()
        if len(a)==4 and a[0].isdigit(): deltas[int(a[0])]=Vector(tuple(map(float,a[1:])))
    return deltas

V,U,G=obj_data(src/'base.obj')
B=sorted({i for f in G['body'] for i,u in f})
def scaled_char(d):
    v=[c.copy() for c in V]
    for name,w in d.items():
        for i,delta in target(name).items(): v[i]+=delta*w
    mini,maxi=min(v[i].y for i in B),max(v[i].y for i in B)
    scale=1.75/(maxi-mini)
    return [Vector((c.x*scale,-c.z*scale,(c.y-mini)*scale)) for c in v],scale
C={}
for n,t in [('Female',{'caucasian-female-young':1}),('Male',{'asian-male-young':.80,'caucasian-male-young':.20})]: C[n]=scaled_char(t)
rigData=json.loads((src/'default.mhskel').read_text())
weights=json.loads((src/'default_weights.mhw').read_text())['weights']
avg=[(a+b)*.5 for a,b in zip(C['Female'][0],C['Male'][0])]
def joint(k,h='head'):
    ids=rigData['joints'][rigData['bones'][k][h]]
    return sum((avg[i] for i in ids),Vector((0,0,0)))/len(ids)
D={}
def bn(name,h,t,parent=None): D[name]={'head':list(h),'tail':list(t),'parent':parent}
hips=joint('root','tail')
bn('Root',(0,0,0),(0,0,.12)); bn('Hips',hips,joint('spine04'),'Root')
bn('Spine',joint('spine04'),joint('spine02'),'Hips')
bn('Chest',joint('spine02'),joint('neck01'),'Spine')
bn('Neck',joint('neck01'),joint('head'),'Chest')
bn('Head',joint('head'),joint('head','tail'),'Neck')
for s in ('L','R'):
    orig=lambda x:joint(x+'.'+s)
    tail=lambda x:joint(x+'.'+s,'tail')
    upper=orig('upperarm01'); elbow=orig('lowerarm01'); wrist=orig('wrist')
    leg=orig('upperleg01'); knee=orig('lowerleg01'); foot=orig('foot'); toe=orig('toe2-1')
    bn(s+'_Clavicle',orig('clavicle'),upper,'Chest')
    bn(s+'_UpperArm',upper,elbow,s+'_Clavicle')
    bn(s+'_Forearm',elbow,wrist,s+'_UpperArm')
    bn(s+'_Hand',wrist,tail('wrist'),s+'_Forearm')
    bn(s+'_Thigh',leg,knee,'Hips');bn(s+'_Shin',knee,foot,s+'_Thigh')
    bn(s+'_Foot',foot,toe,s+'_Shin');bn(s+'_Toe',toe,tail('toe2-3'),s+'_Foot')
    for f,n in enumerate(('Thumb','Index','Middle','Ring','Pinky'),1):
        for k in range(1,4):
            pn=s+'_Hand' if k==1 else f'{s}_{n}_{k-1}'
            bn(f'{s}_{n}_{k}',orig(f'finger{f}-{k}'),tail(f'finger{f}-{k}'),pn)
(out/'assets-src/characters/rig-rest.json').write_text(json.dumps(D,indent=2))

def rig_create():
    arm=bpy.data.armatures.new('Shared_Humanoid'); rig=bpy.data.objects.new('CompanionRig',arm)
    bpy.context.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig; rig.select_set(True); rig.show_in_front=True
    bpy.ops.object.mode_set(mode='EDIT')
    for k,j in D.items():
        b=arm.edit_bones.new(k); b.head=j['head']; b.tail=j['tail']; b.use_deform=k!='Root'
        if j['parent'] is not None:b.parent=arm.edit_bones[j['parent']]
        along=(b.tail-b.head).normalized()
        ref=Vector((0,-1,0)) if abs(along.y)<.8 else Vector((0,0,1))
        b.align_roll(ref)
    bpy.ops.object.mode_set(mode='OBJECT'); rig.select_set(False)
    return rig
rig=rig_create()

def wmap(n):
    gs=n.split('.'); b=gs[0]
    if len(gs)>1:
        s=gs[1]
        for a,p in [('toe','Toe'),('foot','Foot'),('lowerleg','Shin'),('upperleg','Thigh'),('pelvis','Hips'),('wrist','Hand'),('metacarpal','Hand'),('lowerarm','Forearm'),('upperarm','UpperArm'),('shoulder','UpperArm'),('clavicle','Clavicle')]:
            if b.startswith(a):return p if p=='Hips' else s+'_'+p
        if b.startswith('finger'):
            f,j=map(int,b.removeprefix('finger').split('-')); return f'{s}_{("Thumb","Index","Middle","Ring","Pinky")[f-1]}_{j}'
        if b=='breast':return 'Chest'
    if b.startswith('neck'):return 'Neck'
    if b in ('spine01','spine02'):return 'Chest'
    if b in ('spine03','spine04'):return 'Spine'
    if b in ('root','spine05'):return 'Hips'
    return 'Head'
W=defaultdict(lambda:defaultdict(float))
for mb,ww in weights.items():
    bn2=wmap(mb)
    for i,w in ww:W[i][bn2]+=w

def attach_to_rig(obj,source_indices=None,rig_bone=None):
    if rig_bone:
        g=obj.vertex_groups.new(name=rig_bone);g.add([v.index for v in obj.data.vertices],1,'REPLACE')
    else:
        gs={k:obj.vertex_groups.new(name=k) for k in D if k!='Root'}
        for i,sourceid in enumerate(source_indices):
            top=sorted(W[sourceid].items(),key=lambda x:-x[1])[:4]
            if not top: top=[('Head' if obj.data.vertices[i].co.z>1.5 else 'Chest',1)]
            for k,w in top:gs[k].add([i],w/sum(v for a,v in top),'REPLACE')
    mod=obj.modifiers.new('Shared Humanoid Skin','ARMATURE');mod.object=rig;obj.parent=rig

def texture(filename, maxsize=1024, optional=False, grade=None):
    p=src/filename
    if not p.exists():
        if optional:return None
        raise RuntimeError(f'missing texture: {p}')
    im=bpy.data.images.load(str(p),check_existing=True)
    s=max(im.size)
    if s>maxsize: im.scale(round(im.size[0]*maxsize/s),round(im.size[1]*maxsize/s))
    if grade:
        import numpy as np
        rgba=np.empty(len(im.pixels),dtype=np.float32); im.pixels.foreach_get(rgba)
        px=rgba.reshape(-1,4)
        px[:,:3]*=np.array(grade,dtype=np.float32)
        im.pixels.foreach_set(rgba); im.update()
    if not im.packed_file:
        # Force memory pixels into the packed PNG, not the pre-scale source file.
        tmp=out/f'_1024_{p.stem}.png'
        im.file_format='PNG'; im.filepath_raw=str(tmp); im.save(); im.pack(); tmp.unlink()
    return im

def material(name,rgb,rough=.52,tex=None,sss=0,alpha=False):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*rgb,1)
    ns=m.node_tree.nodes; ls=m.node_tree.links; bs=ns.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*rgb,1);bs.inputs['Roughness'].default_value=rough
    bs.inputs['Specular IOR Level'].default_value=.28
    if sss:
        bs.inputs['Subsurface Weight'].default_value=sss;bs.inputs['Subsurface Scale'].default_value=.012
    if tex:
        im=ns.new('ShaderNodeTexImage');im.image=tex;ls.new(im.outputs['Color'],bs.inputs['Base Color'])
        if alpha:ls.new(im.outputs['Alpha'],bs.inputs['Alpha']);m.surface_render_method='DITHERED'
    return m


def mesh_from_faces(name,verts,uv,faces,mat):
    ids=sorted({i for f in faces for i,t in f}); lookup={k:i for i,k in enumerate(ids)}
    me=bpy.data.meshes.new(name);me.from_pydata([verts[i] for i in ids],[],[[lookup[i] for i,j in f] for f in faces]);me.update()
    lay=me.uv_layers.new(name='Atlas')
    for poly,face in zip(me.polygons,faces):
        poly.use_smooth=True
        for li,(_,ui) in zip(poly.loop_indices,face):
            if ui>=0:lay.data[li].uv=uv[ui]
    ob=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(ob);ob.data.materials.append(mat)
    return ob,ids

def proxy(name,v,objpath,clopath,mat,disable_nonzero_offsets=False, remap=False):
    coords,uv,fg=obj_data(objpath)
    raw=clopath.read_text().splitlines(); flag=False; mapped=[]; source_map=[]
    v0=V
    scale=(v[B[-1]]-v[B[0]]).length/(v0[B[-1]]-v0[B[0]]).length
    # Character-space raw proxy offsets are expressed in the base target x, y, z axes.
    # .mhclo's size-adaptation factors are authored as X/Y/Z landmark pairs.
    factors={}
    for line in raw:
        a=line.split()
        if not a or a[0].startswith('#'):continue
        if a[0] in ('x_scale','y_scale','z_scale') and len(a)==4:
            axis='xyz'.index(a[0][0]); q,r=int(a[1]),int(a[2])
            factors[axis]=abs(v[q][(0,2,1)[axis]]-v[r][(0,2,1)[axis]])/float(a[3])
        if a[0]=='verts':flag=True;continue
        if a[0]=='delete_verts':break
        if flag and a[0].isdigit():
            if len(a)==1:
                mapped.append(v[int(a[0])].copy()); source_map.append(([int(a[0])],[1.0]))
            elif len(a)==9:
                ids=list(map(int,a[:3])); ww=list(map(float,a[3:6]));dx,dy,dz=list(map(float,a[6:9]))
                vv=sum((v[i]*w for i,w in zip(ids,ww)),Vector((0,0,0)))
                if not disable_nonzero_offsets: vv+=Vector((dx*factors.get(0,scale),-dz*factors.get(2,scale),dy*factors.get(1,scale)))
                mapped.append(vv); source_map.append((ids,ww))
    if len(mapped)!=len(coords):raise ValueError((objpath,len(coords),len(mapped)))
    ob,ids=mesh_from_faces(name,mapped,uv,[f for fs in fg.values() for f in fs],mat)
    return (ob,[source_map[i] for i in ids]) if remap else ob

faceKeys={'Blink_Left':'eye-left-closure','Blink_Right':'eye-right-closure','Mouth_Open':'mouth-open','Mouth_Wide':'mouth-retraction','Mouth_Round':'mouth-pursing','Smile':'mouth-corner-puller'}
def decorative_proxy(name,d,scale,stem,material_slot,rough,alpha,morphs=None,decimate=None):
    f=src/(stem+'.obj')
    if not f.exists():return None
    tname='teeth.png' if stem=='teeth_base' else stem+'.png'
    m=material(material_slot,(.9,.86,.75),rough,texture(tname),alpha=alpha)
    ob,maps=proxy(name,d,f,src/(stem+'.mhclo'),m,remap=True)
    if decimate:
        bpy.context.view_layer.objects.active=ob
        mod=ob.modifiers.new('Accessory budget','DECIMATE');mod.ratio=decimate
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if morphs:
        ob.shape_key_add(name='Basis',from_mix=False)
        for key,deltas in morphs.items():
            shape=ob.shape_key_add(name=key,from_mix=False)
            for i,base in enumerate(ob.data.vertices):
                if maps and callable(deltas):
                    delta=deltas(base.co)
                else:
                    delta=Vector((0,0,0))
                    ids,ww=maps[i]
                    for q,w in zip(ids,ww):
                        if q in deltas:
                            x,y,z=deltas[q]; delta+=Vector((x,-z,y))*w*scale
                shape.data[i].co=base.co+delta
    attach_to_rig(ob,rig_bone='Head')
    return ob

def build_char(name,d,scale):
    skin_file={'Female':'young_caucasian_female.png','Male':'young_asian_male.png'}[name]
    tex=texture(skin_file,optional=True,grade=(.92,.88,.86) if name=='Female' else (.83,.77,.71))
    rgb={'Female':(.52,.28,.20),'Male':(.51,.29,.16)}[name]
    m=material('Skin',rgb,.54,tex,sss=.016);m.name='Skin_'+name
    body,indices=mesh_from_faces(name+'_Body',d,U,G['body'],m);attach_to_rig(body,indices)
    srcme=body.data.copy(); lookup=list(indices)
    srcme.calc_loop_triangles(); triangles=[tuple(t.vertices) for t in srcme.loop_triangles]
    coords=[v.co.copy() for v in srcme.vertices]
    bvh=BVHTree.FromPolygons(coords,triangles,all_triangles=True)
    a=body.modifiers.new('Mobile topology budget','DECIMATE');a.ratio=.61
    bpy.context.view_layer.objects.active=body;bpy.ops.object.modifier_move_up(modifier=a.name);bpy.ops.object.modifier_apply(modifier=a.name)
    remaps=[]
    for v in body.data.vertices:
        p,_,ii,_=bvh.find_nearest(v.co); tri=triangles[ii]
        w=barycentric_transform(p,*(coords[i] for i in tri),Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)))
        remaps.append((tuple(lookup[i] for i in tri),tuple(w)))
        # Retain exactly four normalized skin weights after Blender interpolates edge collapses.
        current=sorted(((x.group,x.weight) for x in tuple(v.groups)),key=lambda x:-x[1])
        if len(current)>4:
            for g,w0 in current[4:]:body.vertex_groups[g].remove([v.index])
        total=sum(w0 for _,w0 in current[:4])
        if total>1e-8:
            for g,w0 in current[:4]:body.vertex_groups[g].add([v.index],w0/total,'REPLACE')
    bpy.data.meshes.remove(srcme)
    body.shape_key_add(name='Basis',from_mix=False)
    for key,source in faceKeys.items():
        delta=target(source); sk=body.shape_key_add(name=key,from_mix=False)
        for i,(tt,ww) in enumerate(remaps):
            dd=Vector((0,0,0))
            for u,w in zip(tt,ww):
                dv=delta.get(u)
                if dv: dd+=Vector((dv.x,-dv.z,dv.y))*w*scale
            sk.data[i].co=body.data.vertices[i].co+dd
    eyemap='green_eye.png' if name=='Female' else 'brownlight_eye.png'
    eyeMat=material('Eyes_'+name,(.70,.65,.57),.22,texture(eyemap,maxsize=512))
    eyemesh='low-poly'
    eyes=proxy(name+'_Eyes',d,src/(eyemesh+'.obj'),src/(eyemesh+'.mhclo'),eyeMat)
    attach_to_rig(eyes,rig_bone='Head')
    brow=decorative_proxy(name+'_Brows',d,scale,'eyebrow005' if name=='Female' else 'eyebrow001','Brows_'+name,.72,True)
    lash=decorative_proxy(name+'_Lashes',d,scale,'eyelashes01','Lashes_'+name,.70,True,
                          {key:target(srcname) for key,srcname in faceKeys.items() if key.startswith('Blink')})
    # The lower denture follows jaw opening; keep the upper row fixed.
    lowids={i for face in G['helper-lower-teeth'] for i,_ in face}
    upids={i for face in G['helper-upper-teeth'] for i,_ in face}
    lac=sum((d[i] for i in lowids),Vector((0,0,0)))/len(lowids)
    uac=sum((d[i] for i in upids),Vector((0,0,0)))/len(upids)
    # Low/upper helper detection is nearest helper point, not just a horizontal threshold at the rear molars.
    from mathutils.kdtree import KDTree
    kdt=KDTree(len(lowids)+len(upids))
    for i in lowids|upids:kdt.insert(d[i],i)
    kdt.balance()
    jaw=Vector((0,0,-.013)) + Vector((0,.003,0))
    teeth=decorative_proxy(name+'_Teeth',d,scale,'teeth_base','Teeth_'+name,.41,False,
            {'Mouth_Open':lambda coord:jaw if kdt.find(coord)[1] in lowids else Vector((0,0,0))},decimate=.135)
    return tuple(m for m in (body,eyes,brow,lash,teeth) if m is not None)

bodysets={}
for n,(d,scale) in C.items():bodysets[n]=list(build_char(n,d,scale))
# Provide game/integration sources before separate review.
bpy.ops.wm.save_as_mainfile(filepath=str(out/'assets-src/characters/humanoid.blend'),compress=True)
for n in bodysets:
    for m in bpy.context.selected_objects:m.select_set(False)
    for m in [rig]+bodysets[n]:m.select_set(True)
    opts=dict(filepath=str(out/'public/models'/f'character-{n.lower()}.glb'),use_selection=True,
              export_animations=False, export_yup=True,export_morph=True,export_skins=True)
    if os.getenv('CHAR_DRACO')=='1':
        opts.update(export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=7,export_draco_position_quantization=15)
    bpy.ops.export_scene.gltf(**opts)
    print(n,[(m.name,sum(len(p.vertices)-2 for p in m.data.polygons)) for m in bodysets[n]])
