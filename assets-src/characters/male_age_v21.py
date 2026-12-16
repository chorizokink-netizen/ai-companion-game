"""Reweight pinned MPFB2 age shapes, then bake separate age-only visual detail."""
import json, sys
from pathlib import Path
import bpy
import numpy as np

W=Path(sys.argv[sys.argv.index('--')+1]);D=512
ADULT='--adult-v22' in sys.argv
MULT={'CustomAge':.98/.86,'CustomAgeNeg':1.,'CustomAgeLines':1.22} if ADULT else {
  'CustomAge':.86/.51,'CustomAgeNeg':.66/.51,'CustomAgeLines':1.55}
bpy.ops.wm.read_factory_settings(use_empty=True)
def load(p,n=3,kind='<f4'):return np.fromfile(p,dtype=kind).reshape(-1,n)
def save(p,a):a.astype('<f4').tofile(p)
def to_blender(v):return np.ascontiguousarray(v[:,[0,2,1]]*np.array((1.,-1.,1.)),dtype=np.float32)
def from_blender(v):return v[:,[0,2,1]]*np.array((1.,1.,-1.))
def soft(a,b,u):
    q=np.clip((u-a)/(b-a),0.,1.);return q*q*(3-2*q)
def bell(d,w):return np.exp(-((d/w)**2))

audit={}
for item in json.loads((W/'parts.json').read_text()):
    part,key=item['label'],item['key']
    folder=W/part
    basis=load(folder/'BASE.bin')
    src=load(folder/(key+'.POSITION.bin'))
    obj=bpy.data.objects.get(part)
    if not obj:
        mesh=bpy.data.meshes.new(part)
        mesh.from_pydata(to_blender(basis).tolist(),[],[])
        obj=bpy.data.objects.new(part,mesh);bpy.context.scene.collection.objects.link(obj)
        obj.shape_key_add(name='Basis',from_mix=False)
    slot=obj.shape_key_add(name=key,from_mix=False)
    d=src*MULT[key]
    blend=None
    fat=folder/'PhysiqueFaceFull.POSITION.bin'
    if ADULT and key=='CustomAge' and fat.exists():
        x,y,z=basis.T
        cheek=soft(.023,.037,abs(x))*soft(1.515,1.548,y)*(1-soft(1.591,1.609,y))
        # Additional 0.11 of the existing MPFB2 stock head-fat-incr.
        blend=(.11/.23)*cheek[:,None]
        d=d+load(fat)*blend
    posed=to_blender(basis+d)
    slot.data.foreach_set('co',posed.ravel())
    vals=np.empty_like(posed);slot.data.foreach_get('co',vals.ravel())
    delta=from_blender(vals)-basis
    delta[np.abs(d)<1.e-7]=0
    save(folder/(key+'.POSITION.new'),delta)
    n=folder/(key+'.NORMAL.bin')
    if n.exists():
        normal=load(n)*MULT[key]
        extra=folder/'PhysiqueFaceFull.NORMAL.bin'
        if blend is not None and extra.exists():normal=normal+load(extra)*blend
        save(folder/(key+'.NORMAL.new'),normal)
    audit[part+'/'+key]=float(np.max(np.linalg.norm(delta,axis=1))*1000)

# R: height only (no painted wrinkles in the complexion).
# Author the creases in surface coordinates and rasterize to the exact UV
# chart used by all five fitted male stock skins. Stock geometry stays intact.
def face_height(p):
    x,y,z=p.T; u=np.abs(x)
    front=soft(.084,.129,z)
    vanish=soft(.043,.047,u)*(1-soft(.058,.068,u))
    t=np.maximum(0.,u-.046)
    gate=front*vanish
    # Short, curved crow's feet spreading out from the outer corner.
    eye=np.zeros_like(u)
    for slope,base,a,w in ((-.62,1.6339,.165,.00070),(-.19,1.6362,.215,.00077),(.26,1.6382,.138,.00071)):
        y0=base+slope*t+.00037*np.sin(t*190)
        eye+=a*bell(y-y0,w*(1.12 if ADULT else 1.))*gate
    # Small fold between the nose wing and mouth corner; don't ink the lips
    # or the cheek. The broad raised side keeps the bump direction legible.
    nosecurve=.0235+.57*(1.595-y)+.00125*np.sin((y-1.56)*79)
    naso=soft(1.550,1.563,y)*(1-soft(1.585,1.600,y))*front
    fold=.255*bell(u-nosecurve,.00116)*naso
    skinr=.052*bell(u-nosecurve-.0020,.00115)*naso
    return np.clip(.50-(eye+fold)*(1.12 if ADULT else 1.)+skinr,0.,1.)

def face_chart():
    p=load(W/'SKIN.POSITION.bin')
    uv=load(W/'SKIN.UV.bin',2)
    tri=load(W/'SKIN.INDEX.bin',3,'<u4')
    center=p[tri].mean(axis=1)
    f=(center[:,1]>1.539)&(center[:,1]<1.658)&(center[:,2]>.070)&(abs(center[:,0])<.080)
    r=np.full((D,D),.50,dtype=np.float32)
    count=np.zeros_like(r,dtype=np.int16)
    for ids in tri[f]:
        pts=uv[ids]*D
        lo=np.maximum(0,np.floor(pts.min(axis=0)).astype(int))
        hi=np.minimum(D-1,np.ceil(pts.max(axis=0)).astype(int))
        if (hi<lo).any():continue
        X,Y=np.meshgrid(np.arange(lo[0],hi[0]+1)+.5,np.arange(lo[1],hi[1]+1)+.5)
        coords=np.stack((X.ravel(),Y.ravel()),axis=1)
        ab,ac=pts[1]-pts[0],pts[2]-pts[0]
        den=ab[0]*ac[1]-ab[1]*ac[0]
        if abs(den)<1e-8:continue
        ac0=coords-pts[0]
        u=(ac0[:,0]*ac[1]-ac0[:,1]*ac[0])/den
        v=(ab[0]*ac0[:,1]-ab[1]*ac0[:,0])/den
        m=(u>=0)&(v>=0)&(u+v<=1)
        if not m.any():continue
        world=p[ids[0]]+(p[ids[1]]-p[ids[0]])*u[m,None]+(p[ids[2]]-p[ids[0]])*v[m,None]
        X=coords[m,0].astype(int);Y=coords[m,1].astype(int)
        r[Y,X]=face_height(world);count[Y,X]+=1
    return r,count

# G: the scalp mask uses a cylindrical UV chart about rest z=.043m, y=1.50–1.80m;
# B: close stubble uses a smooth field plus sparse mottling, read in beard UV.
U,V=np.meshgrid((np.arange(D)+.5)/D,(np.arange(D)+.5)/D)
Y=1.50+.30*V
A=(U-.5)*2*np.pi
temples=(bell(np.abs(A)-.97,.55)*soft(1.615,1.646,Y)*(1-soft(1.697,1.739,Y)) if ADULT
         else bell(np.abs(A)-.97,.45)*soft(1.616,1.650,Y)*(1-soft(1.687,1.731,Y)))
hair_wave=np.sin((U*167.+V*4.8+.22*np.sin(V*31.+U*8.))*2*np.pi)
hair_slots=(.50+.50*np.cos((U*59.-V*.47)*2*np.pi))**2
hair=temples*(.115+.53*soft(.17,.91,hair_wave)*hair_slots+.14*soft(.64,.93,np.sin(27*U+63*V)))
if ADULT:hair+=temples*(.10+.12*np.clip((.55+.45*hair_wave)*hair_slots,0.,1.))
# Stratified tiny patches, not added white dots: only existing dark stubble
# fibers use this potential when the user has not selected clean shaving.
grain=.36+.14*np.sin((4*U+3*V)*2*np.pi)+.10*np.cos((3*V-5*U)*2*np.pi)
grain+=.17*np.cos((2*U+2*V)*2*np.pi)*np.sin((3*U-2*V)*2*np.pi)
stubble=np.round(np.clip(grain,.12,.68)*18.)/18.
hair=np.round(hair*42.)/42.
R,coverage=face_chart()
atlas=np.stack((R,hair,stubble,np.ones_like(U)),axis=2).astype(np.float32)
img=bpy.data.images.new('V21_Male_Age_Detail',D,D,alpha=False)
img.colorspace_settings.name='Non-Color'
img.pixels.foreach_set(np.ascontiguousarray(atlas[::-1]).ravel())
img.filepath_raw=str(W/'male-age-v21.png');img.file_format='PNG';img.save();img.pack()
audit['atlas']={'dimensions':[D,D],'uvFaceCoverage':int(np.sum(coverage>0)),
                'creaseMin':float(R.min()),'templeMaskMax':float(hair.max()),
                'beardMaskMinMax':[float(stubble.min()),float(stubble.max())]}
(W/'age-audit.json').write_text(json.dumps(audit,indent=2)+'\n')
bpy.ops.wm.save_as_mainfile(filepath=str(W/'male-age-v21.blend'),compress=True)
