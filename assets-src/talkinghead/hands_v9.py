"""Blender-only proportional hands, nail plates and atlas detail."""
import bpy
import numpy as np
from math import sin,pi
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from portrait_v2 import material,mesh,smooth
from portrait_v4 import pack_image
from portrait_v7 import points

DIGITS=('Thumb','Index','Middle','Ring','Pinky')


def warp(p,wrist,side,cast):
    d=p-wrist
    forward=d[...,0]*side
    blend=smooth(-.015,.035,forward)
    male=cast=='marko'
    change=np.zeros_like(d)
    change[...,0]=d[...,0]*(-.205 if male else -.142)*blend
    change[...,1]=d[...,1]*(-.112 if male else -.076)*blend
    # Subtle palm cup; the palm and knuckles retain visible depth.
    longs=smooth(.018,.077,forward)*(1-smooth(.085,.123,forward))
    sides=smooth(.004,.038,abs(d[...,1]))
    change[...,2]=(d[...,2]*.115+.0017*longs*(1-sides))*blend
    return p+change


def proportion(body,arm,cast):
    joints={b.name:np.array(tuple(b.head_local)) for b in arm.data.bones}
    p=points(body.data.shape_keys.reference_key,len(body.data.vertices))
    delta=np.zeros_like(p)
    stats={}
    for sign,side in ((1,'Left'),(-1,'Right')):
        wrist=joints[side+'Hand']
        region=p[:,0]*sign>.645
        delta[region]=warp(p[region],wrist,sign,cast)-p[region]
        before=(p[region,0]*sign).max()-wrist[0]*sign
        after=((p+delta)[region,0]*sign).max()-wrist[0]*sign
        assert .115<after<.153,(cast,side,after)
        stats[side]={'lengthMmBefore':round(1000*before,1),'lengthMmAfter':round(1000*after,1)}
        # Keep the authored bone axes and forearm/wrist position. Move the
        # phalanx pivots by the same world-local field as their surface.
        for n in joints:
            if n.startswith(side+'Hand') and n!=side+'Hand':
                joints[n]=warp(joints[n],wrist,sign,cast)
    for k in body.data.shape_keys.key_blocks:
        a=points(k,len(p))
        k.data.foreach_set('co',(a+delta).ravel())
    body.data.update()
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for b in arm.data.edit_bones:
        if 'Hand' not in b.name or b.name.endswith('Hand'):continue
        t=Vector(joints[b.name])-b.head
        # Equal translations of both endpoints preserve exact local axes.
        b.use_connect=False
        b.head+=t;b.tail+=t
    bpy.ops.object.mode_set(mode='OBJECT')
    return joints,stats


def skin_points(body,joints):
    basis=[v.co.copy() for v in body.data.shape_keys.reference_key.data]
    body.data.calc_loop_triangles()
    faces=[tuple(t.vertices) for t in body.data.loop_triangles if min(abs(basis[i].x) for i in t.vertices)>.645]
    return BVHTree.FromPolygons(basis,faces,all_triangles=True),basis


def nail_plates(body,arm,joints,objects,cast):
    tree,_=skin_points(body,joints)
    verts=[];faces=[];col=[];groups=[]
    for side in ('Left','Right'):
        sign=1 if side=='Left' else -1
        for finger in DIGITS:
            base=side+'Hand'+finger
            a=Vector(joints[base+'3']);b=Vector(joints[base+'4'])
            axis=(b-a).normalized()
            dorsal=Vector((0,-.46 if finger=='Thumb' else 0,1))
            dorsal=(dorsal-axis*dorsal.dot(axis)).normalized()
            across=axis.cross(dorsal).normalized()
            start=len(verts)
            width=(.0047 if cast=='mira' else .00535)*(1.13 if finger=='Thumb' else .79 if finger=='Pinky' else 1)
            for i,t in enumerate((.33,.49,.68,.85,.935)):
                edge=(.57,.96,1.,.88,.57)[i]
                for j,u in enumerate((-1.,-.40,.40,1.)):
                    origin=a.lerp(b,t)+across*(u*width*edge)
                    hit,n,_,_=tree.ray_cast(origin+dorsal*.032,-dorsal,.053)
                    if hit is None:hit,n,_,_=tree.find_nearest(origin+dorsal*.008)
                    lift=.00024+.00033*(1-u*u)*sin(pi*t)
                    verts.append(hit+n*lift)
                    # Bare satin keratin, a subtle nail-bed gradient and pale free rim.
                    pale=(0,.01,.03,.075,.132)[i]+.023*(1-u*u)
                    tone=np.array((.515,.316,.291) if cast=='mira' else (.424,.249,.207))
                    if side=='Right':tone*=.975
                    rgb=tone+pale*np.array((.78,.83,.80))
                    col.append((*rgb,1.));groups.append(base+'3')
            for i in range(4):
                for j in range(3):
                    k=start+i*4+j;f=(k,k+4,k+5,k+1)
                    if (verts[f[1]]-verts[k]).cross(verts[f[3]]-verts[k]).dot(dorsal)<0:f=f[::-1]
                    faces.append(f)
    m,bs=material(cast.title()+' • bare satin nails',(.41,.25,.21),.62,'Fiber')
    m.use_backface_culling=True
    bs.inputs['Specular IOR Level'].default_value=.21
    nail=mesh(cast.title()+'_Bare_Nail_Plates',verts,faces,m,col)
    for name in sorted(set(groups)):
        g=nail.vertex_groups.new(name=name)
        g.add([i for i,n in enumerate(groups) if n==name],1.,'REPLACE')
    nail.parent=arm
    modifier=nail.modifiers.new('Finger articulation','ARMATURE');modifier.object=arm
    objects.append(nail)
    return {'plates':len(set(groups)),'triangles':2*len(faces),'fingerGroups':sorted(set(groups))}


def hand_atlas(body,joints,cast,out):
    bs=next(n for n in body.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    node=bs.inputs['Base Color'].links[0].from_node
    pic=node.image
    w,h=pic.size
    p=points(body.data.shape_keys.reference_key,len(body.data.vertices))
    rgba=np.empty((h,w,4),dtype=np.float32);pic.pixels.foreach_get(rgba.ravel())
    uv=body.data.uv_layers.active.data
    xyz=np.zeros((h,w,3),dtype=np.float32);mask=np.zeros((h,w),dtype=bool)
    body.data.calc_loop_triangles()
    for tri in body.data.loop_triangles:
        q=p[list(tri.vertices)]
        if min(abs(q[:,0]))<.665:continue
        passed=np.array([tuple(uv[k].uv) for k in tri.loops])*[w,h]-.5
        mn=np.maximum(np.floor(passed.min(0)).astype(int),0)
        mx=np.minimum(np.ceil(passed.max(0)).astype(int),[w-1,h-1])
        if (mx<mn).any():continue
        xx,yy=np.meshgrid(np.arange(mn[0],mx[0]+1),np.arange(mn[1],mx[1]+1))
        a=passed[1]-passed[0];b=passed[2]-passed[0];d=a[0]*b[1]-a[1]*b[0]
        if abs(d)<.00001:continue
        u=((xx-passed[0,0])*b[1]-(yy-passed[0,1])*b[0])/d
        v=(a[0]*(yy-passed[0,1])-a[1]*(xx-passed[0,0]))/d
        ok=(u>=-.001)&(v>=-.001)&(u+v<=1.001)
        samples=q[0]+u[...,None]*(q[1]-q[0])+v[...,None]*(q[2]-q[0])
        xyz[yy[ok],xx[ok]]=samples[ok];mask[yy[ok],xx[ok]]=True
    D=xyz[mask];rgb=rgba[mask,:3]
    assert len(D)>100
    shade=np.zeros(len(D),dtype=np.float32)
    warm=np.zeros(len(D),dtype=np.float32)
    for sign,side in ((1,'Left'),(-1,'Right')):
        own=(D[:,0]*sign>.64)
        wrist=joints[side+'Hand'];roll=(D[:,0]-wrist[0])*sign
        midz=wrist[2]
        palm=(1-smooth(midz-.014,midz-.004,D[:,2]))*own
        knuck=smooth(midz-.021,midz+.008,D[:,2])*own
        # The source palm atlas was very pale under the bright wave key.
        # Bring it toward the forearm first; wrinkles then add local depth.
        palm_correction=palm*smooth(.012,.036,roll)
        shade+=palm_correction*(.105 if cast=='mira' else .082)
        warm+=palm_correction*.017
        # Curved palmar crease, weak diffuse coloring, not a drawn outline.
        center=(D[:,1]-wrist[1])
        life=.054+.35*center+.008*np.sin(34*center)
        crease=np.exp(-((roll-life)/.0029)**2-((center-.006)/.028)**2)
        crease2=np.exp(-((roll-(.069-.29*center))/.0022)**2-(center/.027)**2)
        shade+=palm*(.092*crease+.054*crease2)
        for f in DIGITS:
            j=side+'Hand'+f
            a=joints[j+'1']; b=joints[j+'2']; tip=joints[j+'4']
            length=np.linalg.norm(tip-a);axis=(tip-a)/length
            distance=D-a
            t=distance@axis
            across=distance-t[:,None]*axis
            near=np.exp(-(across[:,1]/.010)**2)*own
            for k,amount in (('1',.08),('2',.155),('3',.078)):
                pivot=joints[j+k]
                u=(D-pivot)@axis
                g=np.exp(-(u/.0020)**2)*near
                shade+=g*amount*(palm+.40*knuck)
                warm+=np.exp(-(u/.0056)**2)*near*knuck*.034
            # A little depth at the webs, fading fully by the first joint.
            web=(1-np.exp(-(across[:,1]/.0075)**2))*np.exp(-(across[:,1]/.015)**2)
            shade+=own*.15*np.exp(-((t-.003)/.011)**2)*web*palm
    shade=np.clip(shade,0,.22)
    cols=np.clip(rgb*(1-shade[:,None])+warm[:,None]*np.array((.42,.065,.028)),0,1)
    rgba[mask,:3]=cols
    node.image=pack_image(cast+'-v9-face-and-hands',rgba,Path(out))
    return {'handTexels':len(D),'creaseAndWebTexels':int((shade>.024).sum()),'maximumTint':float(shade.max())}


def apply_hands(body,arm,objects,out,cast):
    joints,size=proportion(body,arm,cast)
    return {'proportions':size,'nails':nail_plates(body,arm,joints,objects,cast),
            'skin':hand_atlas(body,joints,cast,out)}
