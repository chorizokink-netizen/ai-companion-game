"""Call-only Blender sculpt layer on the released, fitted CC0 meshes.

UV duplicates share the same displacement and normal correction. Output is
a sparse, quantized rest-surface patch, so the existing rig, fit and morph
maps are not re-exported or re-indexed. Coordinates follow glTF Y-up.
"""
import json
from pathlib import Path
import sys
from math import pi
import bpy
import numpy as np
from mathutils import Vector

src, folder = map(Path, sys.argv[sys.argv.index('--') + 1:])
data = json.loads(src.read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)

def soft(a,b,x):
    t = np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)

def vector_norm(a):
    return a / np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-10)

def build_mesh(name,p,tris):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([Vector((x,-z,y)) for x,y,z in p],[],tris.tolist())
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    for polygon in mesh.polygons:
        polygon.use_smooth=True
    return obj

patches={}
for name,row in data.items():
    if name.startswith('groom_'):continue
    p=np.asarray(row['pos'])[:,:3].copy()
    f=np.array(row['idx']).reshape(-1,3)
    anchor, inv=np.unique(np.round(p,5),axis=0,return_inverse=True)
    fx=inv[f]
    _, first=np.unique(inv,return_index=True)
    base=p[first]
    pose=base.copy()
    x,y,z=base.T
    ux=abs(x)
    neighbors=[set() for _ in base]
    edge_count={}
    for a,b,c in fx:
        for i,j in [(a,b),(b,c),(c,a)]:
            if i==j: continue
            neighbors[i].add(j)
            neighbors[j].add(i)
            key=tuple(sorted((i,j)))
            edge_count[key]=edge_count.get(key,0)+1
    neighbors=[np.array(sorted(q),dtype=int) for q in neighbors]
    lid_delta=np.zeros_like(base)
    neck=np.zeros(len(base))
    hem=np.zeros(len(base))

    if name in ('Skin_M_sport','Male_Lashes'):
        # Sculpt through the actual MPFB2 blink field. Where the lid falls
        # on blink, neutral goes up. Lower lid moves only a little downward.
        loc=soft(.014,.019,ux)*(1-soft(.044,.053,ux))*soft(.117,.133,z)
        loc*=soft(1.621,1.629,y)*(1-soft(1.647,1.651,y))
        dy=np.array(row['m'][:2]).reshape((2,-1,3))[:,first,1]
        blink=np.where(x<0,dy[0],dy[1])
        # Morph names are shared, negative-X may be the opposite anatomical
        # eye in a source rig. Select the nonzero authored influence.
        blink=np.where(abs(blink)>.0001,blink,dy[np.argmax(abs(dy),axis=0),np.arange(len(base))])
        lid_delta[:,1]=loc*np.where(blink<0,np.minimum(-blink*.38,.0029),-np.minimum(blink*.17,.00105))
        pose+=lid_delta

    if name=='Skin_M_sport':
        # Shape only the front/side of neck above the shirt. Smooth the ropes
        # without flattening the jaw, shoulder silhouette or Adam's apple.
        neck=soft(1.422,1.454,y)*(1-soft(1.511,1.537,y))*soft(.020,.068,z)
        neck*=1-soft(.069,.095,ux)
        for _ in range(7):
            lap=np.array([pose[q].mean(axis=0)-pose[i] if q.size else (0,0,0) for i,q in enumerate(neighbors)])
            lap[:,0]*=.34
            lap[:,1]*=.08
            pose+=lap*neck[:,None]*.28
        pose=np.clip(pose,base+lid_delta-.0032,base+lid_delta+.0032)

    under_eye=np.zeros(len(base))
    if name=='Skin_F_sport':
        # The dark mark persists with the eye and lash meshes hidden and
        # without the call shader. The front cheek vertex at UV (.855,.551)
        # has the isolated downward normal (-.935 along Y). Fair only the
        # under-eye cheek patch, using its unaffected mirrored side.
        uv=np.asarray(row['pos'])[first,3:]
        under_eye=np.exp(-((uv[:,0]-.8552)/.0059)**2-((uv[:,1]-.5508)/.0078)**2)
        under_eye*=soft(1.610,1.614,y)*(1-soft(1.622,1.626,y))*soft(.128,.134,z)
        ref=np.flatnonzero((x>0)&(y>1.609)&(y<1.628)&(z>.130))
        for i in np.flatnonzero(under_eye>.018):
            mirror=np.array([-x[i],y[i],z[i]])
            q=ref[np.argsort(np.linalg.norm(base[ref]-mirror,axis=1))[:4]]
            w=1./np.maximum(np.linalg.norm(base[q,:2]-mirror[:2],axis=1),.00065)**2
            pose[i,2]+=(np.average(z[q],weights=w)-z[i])*under_eye[i]*.80

    if name.startswith('Outfit_'):
        # True, welded neckline boundary only, not the hem or the UV edges.
        edge=[set() for _ in base]
        for (a,b), num in edge_count.items():
            if num==1:
                edge[a].add(b);edge[b].add(a)
        hem=soft(1.407,1.433,y)*(1-soft(.116,.139,ux))
        if name.startswith('Outfit_F'):
            hem=np.maximum(hem,soft(1.344,1.377,y)*(1-soft(.064,.101,ux))*soft(.086,.126,z))
        for _ in range(2):
            lap=np.array([pose[sorted(q)].mean(axis=0)-pose[i] if len(q)==2 else (0,0,0) for i,q in enumerate(edge)])
            pose+=lap*hem[:,None]*.34
        on=np.array([len(q)==2 for q in edge])
        pose[:,2]+=on*hem*soft(-.012,.045,z)*.00115

    if name.endswith('_Teeth'):
        # Bring the already modeled upper arch just under the upper lip;
        # don't dim it unnaturally or remove the tooth gaps.
        pose[:,1]+=.00205
        pose[:,2]-=.00515
        pose[:,0]*=.985

    if name=='Male_Brows':
        # Subtle lift and arch, away from the newly opened eyelid.
        pose[:,1]+=.0008+.00115*np.exp(-((ux-.039)/.017)**2)

    original=build_mesh(name+' · current',base,fx)
    edited=build_mesh(name+' · v25',pose,fx)
    def normals(obj):
        v=np.array([tuple(a.normal) for a in obj.data.vertices])
        return v[:,[0,2,1]]*np.array([1.,1.,-1.])
    # Blender mesh normals for the deformation difference, plus a small
    # low-pass smoothing of the front neck where custom glTF normals were
    # too sharply modeled. The original normals survive everywhere else.
    newn=normals(edited)
    oldn=normals(original)
    if np.any(neck):
        for _ in range(3):
            newn=vector_norm(np.array([newn[i]*(1-.40*neck[i])+newn[q].mean(axis=0)*(.40*neck[i]) if q.size else newn[i] for i,q in enumerate(neighbors)]))
    normals0=np.asarray(row['normal']).reshape((-1,3))
    if name.endswith('_Teeth') or name.endswith('_Lashes') or name.endswith('_Brows'):
        dn=np.zeros_like(normals0)
    else:
        raw=(newn-oldn)[inv]
        # Avoid altering hard cloth boundary normals, and cap isolated
        # changes around coarse or degenerate triangles in the source.
        dn=np.clip(raw,-.33,.33)*(0.55 if name.startswith('Outfit') else 1.0)
    if np.any(under_eye):
        # Reconstruct a continuous cheek normal from the sound neighbors,
        # not a screen patch or altered skin albedo.
        for i in np.flatnonzero(under_eye>.018):
            ref=neighbors[i]
            ref=ref[np.asarray(row['normal']).reshape((-1,3))[first[ref],2]>.69]
            if ref.size:
                desired=normals0[first[ref]].mean(axis=0)
                desired/=np.linalg.norm(desired)
                affected=(inv==i)
                dn[affected]=(desired-normals0[affected])*under_eye[i]*.98
    if name=='Skin_M_sport':
        # The central front neck needs a gentle cylindrical normal flow
        # rather than the old alternating tendon strokes. Fade the custom
        # field out before jaw, trapezius, collar, and side silhouette.
        field=vector_norm(np.column_stack((x/.081, -.13+.27*(1.498-y)/.075,np.ones_like(x))))
        w=neck*.57
        dn+=((field-normals0[first])*w[:,None])[inv]
        dn=np.clip(dn,-.50,.50)
    dp=pose[inv]-p
    blink=lid_delta[inv]
    cover=np.zeros(len(p))
    if name.startswith('Skin_'):
        # The upper vermilion rolls a little less while articulating. Do
        # not change the resting mouth, the labial seal or the lower jaw.
        px,py,pz=p.T
        male=name=='Skin_M_sport'
        seam=(1.5635 if male else 1.5710)-.052*np.abs(px)
        cover=-.00135*np.exp(-((py-seam)/.0037)**2)*soft(seam-.0021,seam-.0002,py)
        cover*=soft(.133 if male else .145,.146 if male else .155,pz)*(1-soft(.019,.028,abs(px)))
    rows=np.column_stack((np.rint(dp*100000.),np.rint(dn*1000.),np.rint(blink[:,1]*100000.),np.rint(cover*100000.))).astype(int)
    use=np.any(rows!=0,axis=1)
    patches[name]={'vertices':len(p),'delta':np.column_stack((np.flatnonzero(use),rows[use])).ravel().tolist()}
    print(name,len(p),int(use.sum()),float(np.linalg.norm(dp,axis=1).max()))
for family in ('man','woman'):
    tag='M' if family=='man' else 'F'
    prefix='Male' if family=='man' else 'Female'
    rows={name:data for name,data in patches.items() if len(data['delta']) and (name.startswith(prefix+'_') or f'_{tag}_' in name)}
    # Small irregular tapered cards follow the visible break in each of
    # the default groom's Blender silhouette. Other grooms keep their own
    # linked cards and receive the same filtered alpha treatment.
    fx=np.array([-.060,-.052,-.043,-.034,-.025,-.017,-.008,0,.009,.018,.026,.034,.044,.053,.061])
    fy=np.array([1.682,1.687,1.699,1.700,1.705,1.704,1.710,1.704,1.700,1.702,1.706,1.698,1.695,1.687,1.679]) if family=='man' else np.array([1.626,1.637,1.655,1.671,1.693,1.702,1.711,1.711,1.709,1.701,1.688,1.667,1.652,1.635,1.620])
    data_h=data['groom_'+family]
    points=np.asarray(data_h)[:,:3]
    rng=np.random.default_rng(5011 if family=='man' else 5009)
    cards=[]
    count=30 if family=='man' else 41
    for xx in np.linspace(-.051,.051,count)+rng.uniform(-.0014,.0014,count):
        yy=np.interp(xx,fx,fy)+rng.uniform(.001,.0035)
        front=points[(np.abs(points[:,0]-xx)<.007)&(np.abs(points[:,1]-yy)<.009)&(points[:,2]>.115)]
        if len(front)<3:continue
        zz=np.percentile(front[:,2],77)+rng.uniform(.0001,.0013)
        length=rng.uniform(.004,.0084)
        width=rng.uniform(.0010,.0020)
        sweep=rng.uniform(-.0014,.0014)+(.0036*np.sign(xx) if family=='woman' else .0012)
        cards.append((xx,yy,zz,length,width,sweep))
    pos=[];uv=[];indices=[]
    for xx,yy,zz,length,width,sweep in cards:
        start=len(pos)
        for t in (0.,.26,.59,.84,1.):
            for side,u in ((-1,0),(1,1)):
                pos.append((xx+t*t*sweep+side*width*.5*(1.-t*.79),yy-t*length,zz-.0009*t+.00065*np.sin(pi*t)))
                uv.append((u,t))
        for i in range(4):
            a=start+2*i
            indices.extend((a,a+1,a+2,a+1,a+3,a+2))
    build_mesh('V25 fine hair cards '+family,np.array(pos),np.array(indices).reshape(-1,3))
    rows['groom']={'style':'crop' if family=='man' else 'bob','positions':np.rint(np.array(pos)*100000).astype(int).ravel().tolist(),'uv':np.rint(np.array(uv)*100).astype(int).ravel().tolist(),'indices':indices}
    (folder/f'call-surface-{family}-v25.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')

# A directional hair pattern with individually bent, tapered fibers.
# The renderer multiplies this by the original fitted CC0 brow coverage,
# never creating pigment outside the brow cards.
N=256
u,v=np.meshgrid((np.arange(N)+.5)/N,(np.arange(N)+.5)/N)
x=u*N; y=v*N
q=x+(.32+.20*np.cos(u*2*pi))*y+4*np.sin(v*2.7+u*1.1)
strand=np.floor(q/3.3)
hashed=np.mod(np.sin(strand*127.1)*43758.5453,1)
phase=np.abs(np.mod(q/3.3+.11*hashed,1)-.5)
intensity=.19+.81*(1-soft(.12,.49,phase))
intensity*=.66+.34*hashed
rgb=np.dstack((intensity,intensity,intensity,np.ones_like(u))).astype(np.float32)
tex=bpy.data.images.new('CallV25_GroomFibres',N,N,alpha=False)
tex.colorspace_settings.name='Non-Color'
tex.pixels.foreach_set(np.ascontiguousarray(rgb[::-1]).ravel())
tex.filepath_raw=str(folder/'call-brow-fibres-v25.png')
tex.file_format='PNG'
tex.save()

