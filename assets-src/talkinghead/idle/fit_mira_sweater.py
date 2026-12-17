"""Small Blender-side clearance finish for the existing sage sweater GLB.
Retains all topology, textures, material, UV, skin weight and inverse-bind bytes.
"""
import json, math, struct, sys
from pathlib import Path
from mathutils import Vector,Matrix

src,out=map(Path,sys.argv[sys.argv.index('--')+1:][:2])
glb=bytearray(src.read_bytes());n=struct.unpack_from('<I',glb,12)[0]
g=json.loads(glb[20:20+n]);data=28+n
def smooth(a,b,t):
    f=max(0.,min(1.,(t-a)/(b-a)))
    return f*f*(3-2*f)
def band(a,b,c,d,q):return smooth(a,b,q)*(1-smooth(c,d,q))

def place(p):
    x,y,z=p;a=abs(x);s=math.copysign(1.,x)
    # Untangle the torso where the established knitted body meets the
    # upper sleeve. No-bump fades preserve the fitted center and hem.
    side=band(.079,.111,.156,.202,a)*band(1.17,1.215,1.338,1.394,y)
    front=smooth(-.015,.083,z);clear=side*(.0040+.0045*front)
    lift_front=side*front*.0063
    # Feather around the two points under the crew-neck stand; preserve the
    # protected central V and the shape/length of the band.
    collar=band(.047,.063,.104,.133,a)*band(1.386,1.422,1.470,1.520,y)*smooth(.011,.074,z)
    lift_front+=.0070*collar
    lift_up=.0018*collar
    # Tailoring clearance supported around outer-upper sleeve and the
    # wrist material fold. The little radius increase keeps the cuff open.
    sleeve=band(.178,.206,.295,.340,a)
    sleeve*=band(1.32,1.340,1.447,1.469,y)
    cuff=smooth(.618,.653,a)
    radial=Vector((0,y-1.385,z-.018))
    radial=radial.normalized() if radial.length>.006 else Vector((0,0,1.))
    return p+Vector((s*clear,lift_up,lift_front))+radial*(.0031*sleeve+.0033*cuff)

def info(i):
    a=g['accessors'][i];v=g['bufferViews'][a['bufferView']]
    assert a['type']=='VEC3' and a['componentType']==5126
    return (a,data+v.get('byteOffset',0)+a.get('byteOffset',0),v.get('byteStride',12))
def get(ptr):return Vector(struct.unpack_from('<fff',glb,ptr))
def setv(ptr,p):struct.pack_into('<fff',glb,ptr,*p)
maxmove=0;edits=0;seen=set()
for m in g['meshes']:
    for pm in m['primitives']:
        pidx=pm['attributes']['POSITION'];nidx=pm['attributes']['NORMAL']
        if pidx in seen:continue
        seen.add(pidx)
        pa,p,ps=info(pidx);na,v,ns=info(nidx)
        assert pa['count']==na['count']
        bounds=[]
        for i in range(pa['count']):
            j=p+ps*i;r=v+ns*i
            old=get(j);new=place(old)
            e=(old-new).length
            maxmove=max(maxmove,e);edits+=e>.00005
            bounds.append(new)
            if e<1e-8:continue
            setv(j,new)
            # Finite-difference deformation gradient reshapes the original
            # authored smooth normals; no triangulation or seam split changes.
            jac=Matrix.Identity(3)
            for k in range(3):
                d=Vector((1e-4 if k==u else 0 for u in range(3)))
                dif=(place(old+d)-place(old-d))/(2e-4)
                for l in range(3):jac[l][k]=dif[l]
            norm=jac.inverted_safe().transposed()@get(r)
            setv(r,norm.normalized())
        pa['min']=[min(p[i] for p in bounds) for i in range(3)]
        pa['max']=[max(p[i] for p in bounds) for i in range(3)]
chunk=json.dumps(g,separators=(',',':'),ensure_ascii=False).encode()
chunk+=b' '*((-len(chunk))%4);tail=glb[20+n:]
header=struct.pack('<4sIIII',b'glTF',2,20+len(chunk)+len(tail),len(chunk),0x4e4f534a)
out.write_bytes(header+chunk+tail)
print('Localized sweater fit',edits,'vertices, max',round(maxmove*1000,3),'mm,',out.stat().st_size,'B')
