"""Blender-only skin, rig and morph authoring for the two TalkingHead exports.

Input GLBs are losslessly unpacked with transport.mjs. The external RPM sample
is inspected for coordinate frames only; no sample geometry, weights or textures
enter the outputs. Functional targets are verified MakeHuman/MPFB CC0 data.
"""
import bpy
import hashlib
import json
import numpy as np
from pathlib import Path
import sys
import zipfile
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
sys.path.insert(0,str(HERE.parent/'characters'))
from reconstruct_male_head_v18 import uv_data, bary
from portrait_v2 import BodySurface, bind_collar, eyes_v2, lengthen_mira
from portrait_v3 import fit_marko_shoulders, relaxed_upper_lid, tune_oral_helpers, tune_visemes
from portrait_v4 import finish_dentition, finish_hairline, finish_mira_skin, recess_original_edge
W=Path(sys.argv[sys.argv.index('--')+1])
CAST=sys.argv[sys.argv.index('--')+2]
OUT=Path(sys.argv[sys.argv.index('--')+3])
OUT.mkdir(parents=True,exist_ok=True)
FACE='Female' if CAST=='woman' else 'Male'
HAIR='Hair_F_Bob' if CAST=='woman' else 'Hair_M_Crop'
HANDLE='mira' if CAST=='woman' else 'marko'
PACKS={
 'faceunits01':('d113107bd7eb59f3af4df6fc0ec29bfcc593f496d0b336aec14f086a80ce7146','faceunits'),
 'visemes02':('a69ab6fb95ddd5f56f70acc7e859f5f9c6ae613c527d577ea1571eff2183d29e','visemes'),
}
def xyz(p):return np.asarray(p)
def swizzle(p):return p[:,[0,2,1]]*[1,1,-1]
def unswizzle(p):return p[:,[0,2,1]]*[1,-1,1]
def clamp(x,a,b):return np.minimum(b,np.maximum(a,x))
def step(a,b,x):
    t=clamp((x-a)/(b-a),0,1)
    return t*t*(3-2*t)
def npco(items):
    a=np.empty((len(items),3),dtype=np.float32)
    items.foreach_get('co',a.ravel())
    return a
def objco(ob):
    return xyz([tuple(ob.matrix_world@Vector(p)) for p in npco(ob.data.vertices)])
def load(p):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(p),bone_heuristic='BLENDER',merge_vertices=False)
    objects=list(set(bpy.data.objects)-before)
    return next(o for o in objects if o.type=='ARMATURE'),{o.name.split('.')[0]:o for o in objects if o.type=='MESH'},objects
def remove(objects):
    for o in objects:bpy.data.objects.remove(o,do_unlink=True)

def read_targets():
    names=[];targets=[];licenses={}
    for pack,(expected,kind) in PACKS.items():
        p=W/'input'/f'{pack}.zip'
        assert hashlib.sha256(p.read_bytes()).hexdigest()==expected
        with zipfile.ZipFile(p) as z:
            cat=json.loads(z.read('packs/'+pack+'.json'))
            for f in sorted(z.namelist()):
                if not f.endswith('.target') or '/'+kind+'/' not in f:continue
                name=Path(f).stem
                assert cat[name]['license']=='CC0',(name,cat[name]['license'])
                content=z.read(f)
                coords=np.zeros((19158,3),float)
                for ln in content.decode().splitlines():
                    row=ln.split()
                    if row and row[0].isdigit():coords[int(row[0])]=[float(x) for x in row[1:4]]
                names.append(name);targets.append(coords*.1)
                licenses[name]=hashlib.sha256(content).hexdigest()
    assert len(names)==67,names
    return names,xyz(targets),licenses

def donor():
    p=W/'input/base.obj'
    assert hashlib.sha256(p.read_bytes()).hexdigest()=='8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
    verts=[];groups={};group=None
    for line in p.read_text().splitlines():
        a=line.split()
        if not a:continue
        if a[0]=='v':verts.append(tuple(float(v)*.1 for v in a[1:4]))
        if a[0]=='g':group=a[1]
        if a[0]=='f':groups.setdefault(group,[]).append([int(k.split('/')[0])-1 for k in a[1:]])
    uv,tris=uv_data(p)
    return xyz(verts),groups,uv,tris

def bake_t(arm):
    # Align upper arm, forearm and palm; preserve the fitted bone lengths.
    # This simply bakes the old avatar/wardrobe into a T bind, not a game animation.
    arm.animation_data_clear()
    for b in arm.pose.bones:b.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    for side,sign in [('L',1),('R',-1)]:
        for name,next_name,d in [('UpperArm','Forearm',(sign,0,0)),
                                  ('Forearm','Hand',(sign,0,0)),
                                  ('Hand','Middle_1',(sign,0,0))]:
            b=arm.pose.bones[side+'_'+name];e=arm.pose.bones[side+'_'+next_name]
            a=b.matrix.translation.copy()
            old=(e.matrix.translation-a).normalized()
            rot=old.rotation_difference(Vector(d)).to_matrix().to_4x4()
            b.matrix=Matrix.Translation(a)@rot@Matrix.Translation(-a)@b.matrix
            bpy.context.view_layer.update()

def tint_material(material,color,roughness):
    # Bake the game's chosen warm skin tint into the actual base atlas with
    # Blender image pixels. Normal, UV, specular and brow textures stay native.
    nodes=material.node_tree.nodes
    bs=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
    base=bs.inputs['Base Color']
    assert base.is_linked
    node=base.links[0].from_node
    assert node.type=='TEX_IMAGE' and node.image
    source=node.image
    w,h=source.size
    pixels=np.empty(w*h*4,dtype=np.float32);source.pixels.foreach_get(pixels)
    pixels=pixels.reshape(-1,4)
    pixels[:,:3]*=xyz(color)[None,:]
    baked=bpy.data.images.new(HANDLE+' skin color',width=w,height=h,alpha=True)
    baked.colorspace_settings.name='sRGB'
    baked.pixels.foreach_set(pixels.ravel())
    baked.filepath_raw=str(OUT/(HANDLE+'-skin-bake.png'))
    baked.file_format='PNG';baked.save();baked.pack()
    node.image=baked
    bs.inputs['Roughness'].default_value=roughness


def neutralize(ob):
    shape=ob.data.shape_keys
    if shape:
        shape.animation_data_clear()
        for key in shape.key_blocks:key.value=0.
    bpy.context.view_layer.update()

def bake_mesh(ob):
    neutralize(ob)
    # None of the face deltas is changed by the T bind.
    shape={}
    if ob.data.shape_keys:
        keys=ob.data.shape_keys.key_blocks
        base=npco(keys[0].data)
        m=xyz(ob.matrix_world.to_3x3())
        shape={key.name:(npco(key.data)-base)@m.T for key in keys if key!=keys[0]}
        ob.shape_key_clear()
    bpy.context.view_layer.update()
    item=ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    p=xyz([tuple(item.matrix_world@v.co) for v in item.data.vertices])
    assert len(p)==len(ob.data.vertices),(ob.name,len(p),len(ob.data.vertices))
    for mod in list(ob.modifiers):ob.modifiers.remove(mod)
    ob.parent=None;ob.matrix_parent_inverse=Matrix.Identity(4);ob.matrix_world=Matrix.Identity(4)
    ob.data.vertices.foreach_set('co',np.asarray(p,dtype=np.float32).ravel())
    ob.data.update()
    return shape

def fit_sleeves(outfit,full_body):
    """Match the fitted sleeve's weights to its underlying upper arm.
    The game sport outfit and skin are distinct meshes. A bound overlap
    has to agree in the stock TalkingHead elbow lift, not only in T bind.
    """
    skin=full_body.data
    skin.calc_loop_triangles()
    coords=npco(skin.vertices).astype(float)
    tris=xyz([tuple(t.vertices) for t in skin.loop_triangles])
    tree=BVHTree.FromPolygons(coords.tolist(),tris.tolist(),all_triangles=True,epsilon=0.)
    source_weights=[{full_body.vertex_groups[g.group].name:g.weight for g in v.groups} for v in skin.vertices]
    names={g.name:g for g in outfit.vertex_groups}
    count=0
    for v in outfit.data.vertices:
        x,y,z=v.co
        blend=float(step(.208,.255,abs(x))*step(1.19,1.27,z))
        if blend<=1.e-4:continue
        point,normal,i,dist=tree.find_nearest(v.co)
        if point is None or dist>.038:continue
        barycentric=np.maximum(0,bary(np.asarray(point),*coords[tris[i]]))
        barycentric/=max(1.e-9,barycentric.sum())
        weights={}
        for src,w in zip(tris[i],barycentric):
            for name,value in source_weights[src].items():weights[name]=weights.get(name,0)+w*value
        if not weights:continue
        prev={outfit.vertex_groups[g.group].name:g.weight for g in v.groups}
        combined={n:prev.get(n,0.)*(1-blend)+weights.get(n,0.)*blend for n in prev.keys()|weights.keys()}
        selected=sorted(combined,key=combined.get,reverse=True)[:4]
        total=sum(combined[n] for n in selected)
        if total<=1.e-8:continue
        for n in prev:names[n].remove([v.index])
        for n in selected:
            if combined[n]<1.e-6:continue
            if n not in names:names[n]=outfit.vertex_groups.new(name=n)
            names[n].add([v.index],combined[n]/total,'REPLACE')
        # A few millimetres of actual cloth clearance reduce brush-through
        # under skin after bending. Feather inward toward the armhole seam.
        front=(v.co-point).dot(normal)
        v.co+=normal*(blend*max(0.,.0055-front))
        count+=1
    outfit.data.update()
    return count


def bind_system(ref,source,eyes):
    # Preserve the fitted body's actual hinge locations; use canonical
    # Mixamo local frames from the upstream reference, not its mesh.
    oldmap={'Hips':'Hips','Spine':'Spine','Spine2':'Chest','Neck':'Neck','Head':'Head'}
    for first,side in [('Left','L'),('Right','R')]:
        for to,orig in [('Shoulder','Clavicle'),('Arm','UpperArm'),('ForeArm','Forearm'),('Hand','Hand'),
                        ('UpLeg','Thigh'),('Leg','Shin'),('Foot','Foot'),('ToeBase','Toe')]:
            oldmap[first+to]=side+'_'+orig
        for digit in ('Thumb','Index','Middle','Ring','Pinky'):
            for i in range(1,4):oldmap[first+'Hand'+digit+str(i)]=f'{side}_{digit}_{i}'
    poses={new:source.matrix_world@source.pose.bones[old].matrix for new,old in oldmap.items()}
    head={n:m.translation.copy() for n,m in poses.items()}
    head['Spine1']=head['Spine'].lerp(head['Spine2'],.56)
    head['HeadTop_End']=head['Head']+Vector((0,0,.156))
    p=objco(eyes)
    for first,sign in [('Left',1),('Right',-1)]:
        selected=p[p[:,0]*sign>0]
        head[first+'Eye']=Vector((selected.min(0)+selected.max(0))/2)
        for digit in ('Thumb','Index','Middle','Ring','Pinky'):
            stem=first+'Hand'+digit
            head[stem+'4']=head[stem+'3']+(head[stem+'3']-head[stem+'2'])*.75
        head[first+'Toe_End']=head[first+'ToeBase']+Vector((0,-.071,0))
    data=bpy.data.armatures.new('Armature')
    target=bpy.data.objects.new('Armature',data);bpy.context.scene.collection.objects.link(target)
    bpy.context.view_layer.objects.active=target;target.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for n,(reference,parent,length) in ref.items():
        if n not in head:continue
        bone=data.edit_bones.new(n)
        bone.head=head[n]
        bone.tail=head[n]+(reference.to_3x3().col[1].normalized())*max(.016,min(.245,length))
        bone.align_roll(reference.to_3x3().col[2].normalized())
        bone.use_connect=False
        if parent and data.edit_bones.get(parent):bone.parent=data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    assert set(head)=={b.name for b in data.bones},set(head).difference(b.name for b in data.bones)
    return target,{old:new for new,old in oldmap.items()}|{'Root':'Hips'}

def rebind(ob,arm,mapping,mode='skin'):
    if mode=='skin':
        # The old Root has no useful weights; defensively consolidate it
        # only if it exists. Unmapped weights are not permitted.
        root=ob.vertex_groups.get('Root');hips=ob.vertex_groups.get('Hips')
        if root and hips:
            for v in ob.data.vertices:
                rw=next((x.weight for x in v.groups if x.group==root.index),0.)
                if rw>0:hips.add([v.index],rw,'ADD')
            ob.vertex_groups.remove(root)
        for g in ob.vertex_groups:
            assert g.name in mapping,(ob.name,g.name)
            g.name=mapping[g.name]
    else:
        ob.vertex_groups.clear()
        if mode=='eyes':
            for n,s in [('LeftEye',1),('RightEye',-1)]:
                group=ob.vertex_groups.new(name=n)
                group.add([v.index for v in ob.data.vertices if v.co.x*s>=0],1.,'REPLACE')
        else:
            group=ob.vertex_groups.new(name='Head');group.add(list(range(len(ob.data.vertices))),1.,'REPLACE')
    ob.parent=arm
    mod=ob.modifiers.new('Mixamo bind','ARMATURE');mod.object=arm

def rest_uv(ob):
    # Blender import swaps V relative to the glTF atlas used by uv_data().
    uv=ob.data.uv_layers.active.data
    out=np.zeros((len(ob.data.vertices),3))
    for loop in ob.data.loops:
        u,v=uv[loop.index].uv
        out[loop.vertex_index]=(u,1.-v,0.)
    return out

def transfer_body(ob,raw,uv,tri,targets):
    p=swizzle(npco(ob.data.vertices))
    uv2=rest_uv(ob)
    tree=BVHTree.FromPolygons(uv.tolist(),tri[:,:,1].tolist(),all_triangles=True,epsilon=0.)
    ids=np.zeros((len(p),3),int); weights=np.zeros((len(p),3)); errors=np.ones(len(p))
    for i in np.flatnonzero(p[:,1]>1.459):
        h,_,f,err=tree.find_nearest(Vector(uv2[i]))
        if h is None or err>.005:continue
        row=tri[f]
        ids[i]=row[:,0];weights[i]=bary(np.asarray(h),*uv[row[:,1]]);errors[i]=err
    native=np.sum(raw[ids]*weights[...,None],axis=1)
    valid=(errors<.001)&(p[:,1]>1.50)&(p[:,1]<1.663)&(p[:,2]>.049)&(abs(p[:,0])<.083)
    assert valid.sum()>240,valid.sum()
    # Independent fitted axes (not cross-axis shear); margins taper into
    # jaw/temples. Thus MPFB units move the adopted native features only.
    scale=[];offset=[]
    for ax in range(3):
        q=native[valid,ax];z=p[valid,ax]
        m,v=np.linalg.lstsq(np.c_[q,np.ones(len(q))],z,rcond=None)[0]
        scale.append(clamp(m,.84,1.22));offset.append(np.median(z-q*scale[-1]))
    scale=xyz(scale);offset=xyz(offset)
    active=step(1.47,1.52,p[:,1])*(1.-step(.0008,.0048,errors))
    dense=np.einsum('kvic,vi->kvc',targets[:,ids,:],weights)*active[None,:,None]*scale[None,None,:]
    # Keep coincident UV splits watertight and favor the most reliable sample.
    _,inv=np.unique(np.rint(p*100000.).astype(np.int32),axis=0,return_inverse=True)
    rep=np.full(inv.max()+1,-1,dtype=np.int64)
    for j in np.argsort(-errors,kind='stable'):rep[inv[j]]=j
    return p,dense[:,rep[inv]],scale,offset,int(valid.sum())

def apply_shapes(ob,names,deltas):
    basis=npco(ob.data.vertices)
    ob.shape_key_add(name='Basis',from_mix=False)
    report={}
    for name,d in zip(names,deltas):
        d=d.copy();d[np.linalg.norm(d,axis=1)<.000045]=0
        # Quantize only translations below 25 micrometers for small assets.
        d=np.rint(d*40000.)/40000.
        k=ob.shape_key_add(name=name,from_mix=False)
        k.data.foreach_set('co',np.asarray(basis+unswizzle(d),dtype=np.float32).ravel())
        k.value=0
        report[name]=round(float(np.max(np.linalg.norm(d,axis=1))*1000),3)
    return report

def ocular_shapes(ob):
    # TalkingHead targets these actual ARKit keys, not eye-bone rotation.
    # Rotate each textured globe independently at its fitted pivot; transforms
    # are ordinary Blender shape key displacements on the original eyes.
    p=swizzle(npco(ob.data.vertices))
    names=[];deltas=[]
    for side,sign in [('Left',1),('Right',-1)]:
        mask=p[:,0]*sign>0
        center=(p[mask].min(0)+p[mask].max(0))*.5
        for direction,axis,theta in [('In',(0,1,0),-sign*.30),('Out',(0,1,0),sign*.29),
                                     ('Up',(1,0,0),-.24),('Down',(1,0,0),.24)]:
            q=xyz(Quaternion(axis,theta).to_matrix())
            d=np.zeros_like(p)
            d[mask]=(p[mask]-center)@q.T-(p[mask]-center)
            names.append('eyeLook'+direction+side);deltas.append(d)
    return apply_shapes(ob,names,deltas)


def attachment(ob,p,dense):
    # Skin overlays (lashes, brows, beard) inherit exact nearby facial motion.
    tree=KDTree(len(p))
    for i,v in enumerate(p):tree.insert(v,i)
    tree.balance();out=[]
    for v in swizzle(npco(ob.data.vertices)):
        near=tree.find_n(Vector(v),3)
        w=xyz([1./max(.0003,x[2])**2 for x in near]);w/=w.sum()
        out.append(np.sum(dense[:,[x[1] for x in near]]*w[None,:,None],axis=1))
    return np.swapaxes(xyz(out),0,1)

def mouth_helpers(ob,raw,groups,targets,scale):
    p=swizzle(npco(ob.data.vertices))
    z=np.percentile(p[:,1],50)
    out=np.zeros((len(targets),len(p),3))
    for family,mask in [('upper-teeth',p[:,1]>=z),('lower-teeth',p[:,1]<z)]:
        ids=np.unique(np.asarray(groups['helper-'+family],dtype=int).ravel())
        # Preserve the actual game dental shape and bind. Stock average
        # motion within each native arch captures jaw separation and travel.
        out[:,mask]=targets[:,ids].mean(axis=1)[:,None,:]*scale
    return out,z

def tongue(raw,groups,targets,scale,offset,teeth_mid):
    faces=groups['helper-tongue']
    ids=np.unique(np.asarray(faces,dtype=int).ravel())
    lut={j:i for i,j in enumerate(ids)}
    p=raw[ids]*scale+offset
    # Native helper stands immediately above the lower dental arch. The
    # existing teeth are a separate target, so re-center the tongue in it.
    p[:,1]+=teeth_mid-.004-np.median(p[:,1])
    p[:,2]-=.008
    mesh=bpy.data.meshes.new('Tongue')
    mesh.from_pydata(unswizzle(p),[],[[lut[j] for j in f] for f in faces]);mesh.update()
    ob=bpy.data.objects.new('Tongue',mesh);bpy.context.scene.collection.objects.link(ob)
    for f in mesh.polygons:f.use_smooth=True
    mat=bpy.data.materials.new('Tongue');mat.diffuse_color=(.103,.015,.025,1)
    mat.use_nodes=True;bs=mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(.103,.015,.025,1);bs.inputs['Roughness'].default_value=.73
    bs.inputs['Specular IOR Level'].default_value=.13
    mesh.materials.append(mat)
    return ob,targets[:,ids]*scale[None,None,:]

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ref,_,refObjects=load(W/'ref.glb')
    ref_data={b.name:(ref.matrix_world@ref.pose.bones[b.name].matrix,b.parent.name if b.parent else None,b.length) for b in ref.data.bones}
    remove(refObjects)
    src,meshes,base_objects=load(W/(CAST+'.glb'))
    ward,w,ward_objects=load(W/(CAST+'-outfit.glb'))
    body=next(ob for name,ob in w.items() if name.startswith('Skin_'))
    # Fitted-skin GLBs carry geometry only. The game applied this material
    # at load time; embed it here so any standard viewer gets our textures.
    skin=meshes[FACE+'_Body'].data.materials[0]
    body.data.materials.clear();body.data.materials.append(skin)
    tint_material(skin,(.91,.79,.72) if CAST=='woman' else (.86,.72,.64),.73)
    outfit=next(ob for name,ob in w.items() if name.startswith('Outfit_'))
    # For Mira keep the accepted v17 bob as a separate original Blender groom.
    hair=meshes[HAIR]
    if CAST=='woman' and (W/'woman-v17.glb').exists():
        _,old,parts=load(W/'woman-v17.glb')
        hair=old[HAIR];base_objects+=parts
    eyes=meshes[FACE+'_Eyes']
    teeth=meshes[FACE+'_Teeth']
    layers=[meshes[FACE+'_'+n] for n in ('Brows','Lashes')]
    if FACE+'_Beard_V6' in meshes:layers.append(meshes[FACE+'_Beard_V6'])
    keep=[body,outfit,hair,eyes,teeth,*layers]
    bake_t(src);bake_t(ward)
    prior={ob.name:bake_mesh(ob) for ob in keep}
    full=meshes[FACE+'_Body'];bake_mesh(full)
    sleeves=fit_sleeves(outfit,full)
    surface=BodySurface(body)
    portrait={}
    extras=[]
    if CAST=='woman':
        portrait.update(lengthen_mira(outfit,surface))
        portrait['skinFinish']=finish_mira_skin(body,skin,OUT)
    else:
        binding,count=bind_collar(outfit,surface)
        extras.append((binding,'skin'))
        portrait['collarLoopVertices']=count
        portrait['shoulderClothVerticesRefitted']=fit_marko_shoulders(outfit,binding,surface)
    roots=finish_hairline(surface,CAST=='woman')
    extras.append((roots,'head'))
    portrait['hairRootVertices']=len(roots.data.vertices)
    portrait['recessedFringeCorners']=recess_original_edge(hair,CAST=='woman')
    old_eyes=eyes
    eyes=eyes_v2(eyes,HANDLE,OUT)
    keep=[eyes if o==old_eyes else o for o in keep]
    keep.extend(o for o,_ in extras)
    lid_lifts={}
    if CAST=='man':
        for ob in [body,*[o for o in layers if 'Lashes' in o.name]]:
            per=prior[ob.name]
            keys=['Blink_Left','Blink_Right']
            if all(k in per for k in keys):
                ds0=[swizzle(per[k]) for k in keys]
                rise=relaxed_upper_lid(ob,ds0)
                active=np.argmin(np.stack([d[:,1] for d in ds0]),axis=0)
                for i,k in enumerate(keys):per[k][:,2]-=rise*(active==i)
                lid_lifts[ob.name]=float(np.min(rise))
        portrait['upperLidShiftM']=lid_lifts
    # Keep the existing dentition and enamel, but seat it just behind
    # the lip edge so an open vowel shows the oral cavity, not a white bar.
    for v in teeth.data.vertices:v.co.y+=.004
    teeth.data.update()
    tint_materialless=next(n for n in teeth.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    tint_materialless.inputs['Base Color'].default_value=(.63,.56,.47,1.)
    tint_materialless.inputs['Roughness'].default_value=.59
    tint_materialless.inputs['Specular IOR Level'].default_value=.17
    portrait['dentition']=finish_dentition(teeth,prior[teeth.name]['Mouth_Open'])
    arm,mapping=bind_system(ref_data,src,eyes)
    remove([o for o in base_objects+ward_objects if o not in keep])
    for ob in keep:rebind(ob,arm,mapping,'eyes' if ob==eyes else 'head' if ob in (hair,teeth) else dict(extras).get(ob,'skin'))
    names,targets,licensed=read_targets()
    raw,groups,uv,tri=donor()
    p,ds,scale,off,matched=transfer_body(body,raw,uv,tri,targets)
    for name,old in [('eyeBlinkLeft','Blink_Left'),('eyeBlinkRight','Blink_Right')]:
        if old in prior[body.name]:
            # Preserve the existing topology-specific eyelid closure.
            ds[names.index(name)]=swizzle(prior[body.name][old])
    portrait['articulation']=tune_visemes(p,ds,names,CAST=='woman')
    # Facial controls with no affected exterior vertices (e.g. tongueOut)
    # remain present, and move the separately skinned appropriate surface.
    metrics={'avatar':HANDLE,'names':names,'matchedFaceVertices':matched,'sleeveWeightsRefitted':sleeves,'sourceChecksums':licensed,'portraitV4':portrait,'objects':{}}
    metrics['objects'][body.name]=apply_shapes(body,names,ds)
    metrics['objects'][eyes.name]=ocular_shapes(eyes)
    for ob in layers:
        delta=attachment(ob,p,ds)
        for name,old in [('eyeBlinkLeft','Blink_Left'),('eyeBlinkRight','Blink_Right')]:
            if old in prior[ob.name]:delta[names.index(name)]=swizzle(prior[ob.name][old])
        # Do not drag stubble with eyelid/eyebrow shapes.
        if 'Beard' in ob.name:
            for i,n in enumerate(names):
                if n.startswith(('eye','brow')):delta[i]=0
        apply_shapes(ob,names,delta)
    dental,mid=mouth_helpers(teeth,raw,groups,targets,scale)
    for name,old in [('viseme_aa','Mouth_Open'),('viseme_O','Mouth_Round')]:
        if old in prior[teeth.name]:
            i=names.index(name);dental[i]=.45*dental[i]+.55*swizzle(prior[teeth.name][old])
    tune_oral_helpers(dental,names,'teeth',open_native=swizzle(prior[teeth.name]['Mouth_Open']))
    metrics['objects'][teeth.name]=apply_shapes(teeth,names,dental)
    tg,delta=tongue(raw,groups,targets,scale,off,mid);rebind(tg,arm,mapping,'head')
    tune_oral_helpers(delta,names,'tongue')
    metrics['objects'][tg.name]=apply_shapes(tg,names,delta)
    for ob in [*keep,tg]:ob.select_set(True)
    arm.select_set(True);bpy.context.view_layer.objects.active=arm
    bpy.ops.export_scene.gltf(filepath=str(OUT/(HANDLE+'.raw.glb')),export_format='GLB',use_selection=True,
        export_animations=False,export_morph=True,export_morph_normal=False,export_morph_tangent=False,export_yup=True)
    (OUT/(HANDLE+'.metrics.json')).write_text(json.dumps(metrics,indent=2)+'\n')

if __name__=='__main__':main()
