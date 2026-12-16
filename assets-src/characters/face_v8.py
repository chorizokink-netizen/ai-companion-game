"""Blender-only v8 face edits on the shipped mobile avatar and garment meshes.

blender -b -t 4 --python face_v8.py -- ACCESSOR_STAGING
Retains the authoring skin, neutral eye aperture and all six expressions.
The transport helper deals with glTF serialization, meshopt and WebP only.
"""
import bpy
import sys
import json
import math
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree

DT={'Float32Array':np.float32,'Uint32Array':np.uint32,'Uint16Array':np.uint16,'Uint8Array':np.uint8}

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1)
    return v*v*(3-2*v)

def band(x,a,b,c,d):
    return step(a,b,x)*(1-step(c,d,x))

def unit(a):
    return a/np.maximum(np.linalg.norm(a,axis=-1,keepdims=True),1e-12)

def sculpt_female(p):
    x,y,z=p.T
    u=np.abs(x)
    r=p.copy()
    # Relax the angular v6 lower jaw, gradually fading into the neck.
    jaw=band(y,1.495,1.525,1.550,1.604)*band(u,.011,.037,.057,.086)*band(z,.041,.087,.139,.166)
    jaw2=band(y,1.507,1.523,1.542,1.578)*(1-step(.032,.050,u))*step(.079,.131,z)
    r[:,0]-=np.sign(x)*(.0038*jaw+.0011*jaw2*step(.002,.021,u))
    r[:,1]+=.0027*jaw2+.0009*jaw
    r[:,2]-=.0014*jaw2
    # Plump vermilion, not the mouth opening. Leave the mouth corners and nose alone.
    front=step(.143,.157,z)*(1-step(.025,.037,u))
    slit=1.5699-.0043*step(.004,.033,u)
    top=np.exp(-((y-slit-.0043)/.0035)**2)*front
    bottom=np.exp(-((y-slit+.0050)/.0036)**2)*front
    r[:,1]+=.0008*top-.0008*bottom
    r[:,2]+=.00165*top+.00195*bottom
    return r

def normalized_normals(p,n,tris,old_p):
    # Move the existing smooth normal field by the measured surface change,
    # sharing close coincident vertices at UV cuts.
    _,gx=np.unique(np.rint(old_p*1e5).astype(np.int32),axis=0,return_inverse=True)
    def loop_normals(points):
        tri=points[tris]
        faces=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        vert=np.zeros((np.max(gx)+1,3))
        for i in range(3):np.add.at(vert,gx[tris[:,i]],faces)
        return unit(vert)[gx]
    diff=loop_normals(p)-loop_normals(old_p)
    result=unit(n+diff)
    same=np.max(np.abs(diff),axis=1)<1.e-9
    result[same]=n[same]
    return result

def symmetric_lids(p,delta,other,k,male,lash=False):
    """Match original lids to their mirrored authored moves, locally.

    This is deltas only: neutral sockets are untouched, and added contact
    eases away nearer the corners and lash ends.
    """
    s=1 if k==0 else -1
    x,y,z=p.T
    u=np.abs(x)
    side=(x*s>.013)&(x*s<.053)&(y>1.621)&(y<1.649)&(z>.125)
    mate=(x*s<-.013)&(x*s>-.053)&(y>1.621)&(y<1.649)&(z>.125)
    match=np.flatnonzero(mate)
    tree=KDTree(len(match))
    for ix in match:tree.insert(p[ix],int(ix))
    tree.balance()
    re=delta.copy()
    for i in np.flatnonzero(side):
        _, ix, distance=tree.find((-x[i],y[i],z[i]))
        if ix is not None and distance<.0026:
            mirrored=other[ix]*(-1,1,1)
            w=(1-step(.00013,.0026,distance))*.52
            re[i]=delta[i]*(1-w)+mirrored*w
    upper=step(.00035,.00680,-re[:,1])*side
    along=np.exp(-((u-.031)/.0125)**4)
    re[:,1]-=upper*along*(.00088 if male else .00110)
    re[:,2]+=upper*along*(.00053 if male else .00066)
    # The lower margin lifts a fraction of a millimeter into contact as the
    # upper lid descends. Mirrored on both sides, with no iris hiding.
    lo=1.6286
    lower=(0 if male else 1)*np.exp(-((y-lo)/.0025)**2)*along*side*(1-upper)*step(.131,.139,z)
    re[:,1]+=lower*.00054
    re[:,2]+=lower*.00028
    return re

def thinner_brow(p,source_body,final_body,tris):
    a=BVHTree.FromPolygons(source_body.tolist(),tris.tolist(),all_triangles=True)
    b=BVHTree.FromPolygons(final_body.tolist(),tris.tolist(),all_triangles=True)
    r=p.copy()
    for side in (-1,1):
        ids=np.flatnonzero(p[:,0]*side>0)
        xp=np.abs(p[ids,0]); yp=p[ids,1]
        # Smooth arc center follows each authored eyebrow instead of flattening it.
        order=np.argsort(xp)
        weights=np.exp(-((xp[:,None]-xp[None,:])/.0048)**2)
        center=(weights@yp)/np.sum(weights,axis=1)
        taper=.69+.09*step(.041,.060,xp)
        r[ids,1]=center+(yp-center)*taper
    for i in range(len(p)):
        xo,yo,zo=p[i]
        xn,yn,_=r[i]
        start=(xo,yo,.3); front=(0,0,-1)
        orig,_,_,_=a.ray_cast(start,front)
        now,_,_,_=b.ray_cast((xn,yn,.3),front)
        if orig is not None and now is not None:
            r[i,2]=now.z+max(.00058,zo-orig.z)
    return r

def read(dir,name,key,types,dims=-1):
    a=np.fromfile(dir/f'{name}.{key}.bin',dtype=DT[types[key]])
    return a.reshape(-1,dims) if dims>0 else a

def dump(dir,name,key,a,typ='Float32Array',suffix='new'):
    np.asarray(a,dtype=DT[typ]).tofile(dir/f'{name}.{key}.{suffix}')

def patch(dir,name,types,male,body_snapshot):
    readv=lambda key,n=3:read(dir,name,key,types,n)
    p=readv('POSITION')
    n=readv('NORMAL')
    t=readv('indices',3)
    part=name.split('_')[-1]
    lash=part=='Lashes'
    brows=part=='Brows'
    sculpts=not male and not lash and not brows
    if brows:
        if male:return
        q=thinner_brow(p,*body_snapshot)
    else:
        q=sculpt_female(p) if sculpts else p
    if not np.array_equal(q,p):
        nn=normalized_normals(q,n,t,p)
        dump(dir,name,'POSITION',q)
        dump(dir,name,'NORMAL',nn)
    else:nn=n
    deltas=[readv(f'{k}-POSITION') for k in range(6) if f'{k}-POSITION' in types]
    for k,dp in enumerate(deltas):
        if k<2:
            corr=symmetric_lids(p,dp,deltas[1-k],k,male,lash)
        elif sculpts:
            corr=dp.copy()
            if k in (3,4):
                # Less lateral stretching and lipstick pucker under microphone gain.
                corr*=.86 if k==3 else .85
        else:continue
        qq=sculpt_female(p+corr) if sculpts else p+corr
        dq=qq-q if sculpts else corr.copy()
        if sculpts:
            same=(np.max(np.abs(q-p),axis=1)<1.e-9)&(np.max(np.abs(qq-(p+corr)),axis=1)<1.e-9)
            dq[same]=corr[same]
        dump(dir,name,f'{k}-POSITION',dq)
        key=f'{k}-NORMAL'
        if key in types:
            dn=readv(key)
            mn=normalized_normals(qq,unit(n+dn),t,p+dp)-nn
            same_normal=(np.max(np.abs(dq-dp),axis=1)<1.e-9)&(np.max(np.abs(mn-dn),axis=1)<1.e-5)
            mn[same_normal]=dn[same_normal]
            untouched=(np.max(np.abs(dn),axis=1)<1.e-7)&(np.max(np.abs(dq),axis=1)<1.e-7)
            mn[untouched]=0
            dump(dir,name,key,mn)
    return p,q,t

def color_lip_fade(dir,name,types):
    media=dir/types['texture']
    image=bpy.data.images.load(str(media),check_existing=False)
    w,h=image.size
    value=np.empty(w*h*4,dtype=np.float32)
    image.pixels.foreach_get(value)
    texels=value.reshape(h,w,4)
    uv=read(dir,name,'TEXCOORD_0',types,2)
    p=read(dir,name,'POSITION',types,3)
    tri=read(dir,name,'indices',types,3)
    mask=np.zeros((h,w),np.float32)
    for ids in tri:
        if p[ids,1].max()<1.521 or p[ids,1].min()>1.589 or p[ids,2].max()<.094:continue
        a,b,c=uv[ids]*[w,h]-.5
        mn=np.maximum(np.floor(np.min([a,b,c],axis=0)).astype(int),0)
        mx=np.minimum(np.ceil(np.max([a,b,c],axis=0)).astype(int),[w-1,h-1])
        if np.any(mx<mn):continue
        xs,ys=np.meshgrid(np.arange(mn[0],mx[0]+1),np.arange(mn[1],mx[1]+1))
        q0=b-a;q1=c-a;det=q0[0]*q1[1]-q0[1]*q1[0]
        if abs(det)<1.e-5:continue
        u=((xs-a[0])*q1[1]-(ys-a[1])*q1[0])/det
        v=((ys-a[1])*q0[0]-(xs-a[0])*q0[1])/det
        take=(u>=-.007)&(v>=-.007)&(u+v<=1.007)
        xx=xs[take];yy=h-1-ys[take]
        q=np.stack((1-u[take]-v[take],u[take],v[take]),1)@p[ids]
        x,y,z=q.T
        chin=band(y,1.522,1.540,1.554,1.565)*(1-step(.027,.051,np.abs(x)))*step(.096,.142,z)
        above=band(y,1.576,1.580,1.583,1.592)*(1-step(.022,.035,np.abs(x)))*step(.139,.158,z)
        mask[yy,xx]=np.maximum(mask[yy,xx],np.maximum(chin,.36*above))
    # Lift the under-lip/chin cast only, leaving the true lip and face freckle
    # texture unpainted. There is no beard or stubble layer on the female face.
    texels[:,:,:3]+=(1-texels[:,:,:3])*mask[:,:,None]*np.array([.066,.072,.089],np.float32)
    image.pixels.foreach_set(texels.reshape(-1))
    image.update()
    image.filepath_raw=str(dir/'female-skin-v8.png')
    image.file_format='PNG'
    image.save()

def build_teeth(dir,name,types,male):
    original=read(dir,name,'POSITION',types,3)
    opening=read(dir,name,'0-POSITION',types,3)
    source_j=read(dir,name,'JOINTS_0',types,4)
    source_w=read(dir,name,'WEIGHTS_0',types,4)
    # Source dentures bound to the same Head joint. Obtain their translation
    # from the existing rig pose and retain exact animation slot order.
    jawshift=np.median(opening[np.linalg.norm(opening,axis=1)>.006],axis=0)
    jawshift[0]=0
    vertices=[]; polys=[]; colors=[]; delta=[]
    def add_v(v,color,opening_move):
        vertices.append(v);colors.append(color);delta.append(opening_move)
        return len(vertices)-1
    def add_tri(a,b,c):polys.append((a,b,c))
    def crown(x,y,z,width,height,deep,normal,lower,position):
        # Four softened square-plan contours, molded to a flat incisal edge.
        # The front two pairs read as incisors, not uniformly round pebbles.
        s=1 if lower else -1
        tangent=Vector((normal[2],0,-normal[0]))
        axis=Vector(normal)
        opening_move=jawshift if lower else (0,0,0)
        profile=[(0,.71,.64),(.18,.95,.915),(.75,1,1),(1,.79,.64)]
        ivory=np.array([.74,.679,.573])*(1-.021*max(0,position-1))
        if lower:ivory*=.91
        rings=[]
        for t,ww,dd in profile:
            ring=[]
            for j in range(8):
                a=j*math.tau/8+math.pi/8
                c,d=math.cos(a),math.sin(a)
                u=math.copysign(abs(c)**.46,c)*width*.5*ww
                v=math.copysign(abs(d)**.58,d)*deep*.5*dd
                pos=Vector((x,y+s*height*t,z))+tangent*u+axis*v
                tone=ivory*(.84+.16*step(0,.74,t))*(1+.025*d)
                ring.append(add_v(tuple(pos),tone,opening_move))
            rings.append(ring)
        inset=add_v((x,y,z),ivory*.83,opening_move);tip=add_v((x,y+s*height,z),ivory,opening_move)
        for j in range(8):
            k=(j+1)%8
            for r in range(len(rings)-1):
                a,b=rings[r][j],rings[r][k]; c,d=rings[r+1][k],rings[r+1][j]
                f=((a,b,c),(a,c,d))
                for tri in f:add_tri(*(tri[::-1] if lower else tri))
            u=(inset,rings[0][k],rings[0][j]);v=(tip,rings[-1][j],rings[-1][k])
            add_tri(*(u[::-1] if lower else u));add_tri(*(v[::-1] if lower else v))
    def gum(lower,central_y,front_z):
        # Discreet warm backing defines the incisal profiles against the oral
        # cavity without white gums or a solid cartoon-colored strip.
        move=jawshift if lower else (0,0,0)
        count=15;rows=[]
        for i in range(count):
            x=(i/(count-1)-.5)*(.059 if male else .052)
            z=front_z-23*x*x-.00385
            end=abs(x)*.12
            y=central_y+(-.0010 if lower else .0012) + (end if lower else -end)
            base=(.155,.054,.047) if lower else (.191,.068,.052)
            rows.append([add_v((x,y,z),base,move),add_v((x,y+(-.0058 if lower else .0062),z-.0018),base,move)])
        for i in range(count-1):
            a,b=rows[i];d,c=rows[i+1]
            add_tri(a,d,c);add_tri(a,c,b)
    for lower in (False,True):
        offsets=(.00276,.00778,.01214,.01695,.02141) if lower else (.00323,.00920,.01445,.01955,.02435)
        widths=(.00528,.00450,.00423,.00436,.00421) if lower else (.00613,.00518,.00487,.00479,.00478)
        tip=(1.5571 if male else 1.5676) if lower else (1.5547 if male else 1.5643)
        front=(.13925 if male else .13730) if lower else (.14466 if male else .14324)
        gum(lower,tip,front)
        for side in (-1,1):
            for i,(cx,w) in enumerate(zip(offsets,widths)):
                fac=1.08 if male else 1.
                x=cx*side*fac
                normal=unit(np.array([(45*x),0,1.]))
                z=front-23*x*x-.00153
                # A continuous bite line; barely staggered distal crowns remain natural.
                edge=(0,.00046,.00011,.00088,.00137)[i]
                crown_h=(.0068,.0064,.00645,.0057,.0053)[i]*(.89 if lower else 1.)
                gy=tip+(edge*(-1 if lower else 1))+(-crown_h if lower else crown_h)
                crown(x,gy,z,w*fac,crown_h,.0032+max(0,i-1)*.0004,normal,lower,i)
    # Ask Blender to calculate the outward smooth crown normals.
    mesh=bpy.data.meshes.new(f'{name} V8 ceramic crowns')
    mesh.from_pydata(vertices,[],polys)
    mesh.update()
    for poly in mesh.polygons:poly.use_smooth=True
    # Check orientation and recalculate per disconnected solid with BMesh.
    import bmesh
    bm=bmesh.new();bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh);bm.free();mesh.update()
    faces=np.array([tuple(f.vertices) for f in mesh.polygons],np.uint16)
    n=np.asarray([tuple(v.normal) for v in mesh.vertices],np.float32)
    v=np.asarray(vertices,np.float32)
    # Thin soft normal guarding at gum sheets and no animation on sculpted crowns themselves.
    n=unit(n)
    zeros=np.zeros_like(v)
    # All denture verts from the CC0 proxy share a single Head influence.
    j=np.repeat(source_j[:1],len(v),axis=0)
    w=np.repeat(source_w[:1],len(v),axis=0)
    arrays={'POSITION':v,'NORMAL':n,'JOINTS_0':j,'WEIGHTS_0':w,'indices':faces,
        'COLOR_0':np.rint(np.clip(np.column_stack((colors,np.ones(len(v)))),0,1)*255),'0-POSITION':np.asarray(delta),'0-NORMAL':zeros}
    meta={a:('Uint16Array' if a=='indices' else 'Uint8Array' if a=='COLOR_0' else types[a]) for a in arrays}
    for key,a in arrays.items():dump(dir,name,key,a,meta[key],'tooth')
    (dir/(name+'.tooth.json')).write_text(json.dumps(meta))
    print(name,len(v),'vertices',len(faces),'triangles',flush=True)

if __name__=='__main__':
    raw=Path(sys.argv[sys.argv.index('--')+1])
    for directory in sorted(raw.iterdir()):
        male=directory.name=='man' or directory.name.startswith('outfit-man-')
        meta=json.loads((directory/'source.json').read_text())
        body_snapshot=None
        for name,types in sorted(meta.items(),key=lambda d:0 if d[0].endswith('_Body') else 1):
            if name.endswith('_Eyes'):continue
            if name.endswith('_Teeth'):
                build_teeth(directory,name,types,male)
                continue
            res=patch(directory,name,types,male,body_snapshot)
            if name.endswith('_Body'):
                body_snapshot=res
                if not male:color_lip_fade(directory,name,types)
        print('Baked',directory.name,flush=True)
