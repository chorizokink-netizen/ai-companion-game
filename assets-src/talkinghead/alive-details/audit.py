"""Blender head/cloth clearance check in normalized bind space.
Run extract.mjs, then blender -b -t 2 --python-exit-code 1 -P assets-src/talkinghead/alive-details/audit.py.
Compare to pre-existing contacts at the authored hair roots, not to an
unrealistic intersection-free scalp that the licensed meshes never had.
"""
import base64, json, math, sys
from pathlib import Path
from mathutils.bvhtree import BVHTree
from mathutils import Euler, Matrix, Vector

def points(part):
    values=part['position']
    return [Vector(values[i:i+3]) for i in range(0,len(values),3)]

def tris(part):
    values=part['triangles']
    return [tuple(values[i:i+3]) for i in range(0,len(values),3)]

def bvh(pos,tri):
    return BVHTree.FromPolygons(pos,tri,all_triangles=True)

def smooth(a,b,v):
    t=min(1,max(0,(v-a)/(b-a)))
    return t*t*(3-2*t)

def sway(pos,yaw,pitch,male,weights):
    out=[]
    for (x,y,z),weight in zip(pos,weights):
        side=smooth(.032,.122,abs(x))
        back=1-smooth(-.105,-.018,z)
        free=max(side,back)*(1-smooth(*((.925,.980) if male else (.815,.978)),y))
        free*=smooth(*((.710,.780) if male else (.508,.588)),y)
        free*=weight/255
        sign=math.copysign(1,x) if x else 0
        out.append(Vector((x+sign*side*free*max(0,-sign*yaw)*(.0027 if male else .0066),
                            y,z-back*free*abs(pitch)*(.0022 if male else .0048))))
    return out

def gltf_matrix(values):
    return Matrix([values[col*4:col*4+4] for col in range(4)]).transposed()

def skeleton(spec,pitch,yaw,breath):
    parents={}
    def joint(i):
        if i not in parents:
            node=spec[i]
            mat=gltf_matrix(node['local'])
            if node['name'] in ('Neck','Head'):
                f=.2 if node['name']=='Neck' else .8
                mat=mat @ Euler((-pitch*f,yaw*f,0),'YXZ').to_matrix().to_4x4()
            if breath:
                scale=Vector((.032,.016,.096))
                if node['name']=='Spine1':
                    mat=mat @ Matrix.Diagonal(Vector((1+scale.x,1+scale.y,1+scale.z,1)))
                elif node['name'] in ('Neck','LeftArm','RightArm'):
                    mat=mat @ Matrix.Diagonal(Vector((1/(1+scale.x),1/(1+scale.y),1/(1+scale.z),1)))
            parents[i]=joint(node['parent']) @ mat if node['parent']>=0 else mat
        return parents[i]
    return [joint(i) @ gltf_matrix(node['inv']) for i,node in enumerate(spec)]

def skinned(p,j,w,matrices):
    out=[]
    for i,point in enumerate(p):
        start=i*4
        transformed=Vector((0,0,0))
        for bone,weight in zip(j[start:start+4],w[start:start+4]):
            if weight:transformed+=weight*(matrices[bone] @ point)
        out.append(transformed)
    return out

audited={}; masks={}
for cast,parts in json.load(open('/tmp/rb-alive-bind.json')).items():
    hair=parts['Rocketbox_Hair']; p=points(hair); t=tris(hair)
    fixed=[bvh(points(parts[n]),tris(parts[n])) for n in ('Rocketbox_Head','Rocketbox_Cloth')]
    base=[set(bvh(p,t).overlap(other)) for other in fixed]
    # Fade all close contacts out before the runtime spring can move them.
    # Pin every corner of existing surface crossings, including coincident
    # copies on the reverse side of double-wound cards.
    pin={tuple(p[k]) for pairs in base for triangle,_ in pairs for k in t[triangle]}
    weights=[]
    for v in p:
        clearance=min(other.find_nearest(v)[3] for other in fixed)
        weight=smooth(.0015,.015,clearance)
        weights.append(0 if tuple(v) in pin else round(weight*255))
    posed=[]
    for yaw in (-40,-20,0,20,40):
        for pitch in (-11,0,11):
            for breath in (0,1):
                matrices=skeleton(parts['skin'],math.radians(pitch),math.radians(yaw),breath)
                fixed_pose=[]
                for name in ('Rocketbox_Head','Rocketbox_Cloth'):
                    q=parts[name]
                    fixed_pose.append(bvh(skinned(points(q),q['joints'],q['weights'],matrices),tris(q)))
                posed_hair=bvh(skinned(p,hair['joints'],hair['weights'],matrices),t)
                posed.append((matrices,fixed_pose,[set(posed_hair.overlap(other)) for other in fixed_pose]))
    for attempt in range(8):
        new_pairs=[set(),set()]
        max_move=0
        for yaw in (-1,-.75,-.5,-.25,0,.25,.5,.75,1):
            for pitch in (0,.25,.5,.75,1):
                moved=sway(p,yaw,pitch,cast=='marko',weights)
                max_move=max(max_move,max((a-b).length for a,b in zip(p,moved)))
                hair_bvh=bvh(moved,t)
                for i, other in enumerate(fixed):
                    new_pairs[i].update(set(hair_bvh.overlap(other))-base[i])
        posed_new=[set(),set()]
        for matrices, posed_fixed, posed_base in posed:
            for yaw,pitch in ((-1,-1),(-1,0),(0,1),(1,0),(1,1)):
                moved=sway(p,yaw,pitch,cast=='marko',weights)
                shell=bvh(skinned(moved,hair['joints'],hair['weights'],matrices),t)
                for i,other in enumerate(posed_fixed):
                    posed_new[i].update(set(shell.overlap(other))-posed_base[i])
        new=[len(pairs) for pairs in new_pairs]
        for num,pairs in enumerate(posed_new):
            new_pairs[num].update(pairs)
        if not any(new_pairs):break
        pin.update(tuple(p[k]) for pairs in new_pairs for triangle,_ in pairs for k in t[triangle])
        weights=[0 if tuple(v) in pin else weight for v,weight in zip(p,weights)]
    masks[cast]=base64.b64encode(bytes(weights)).decode()
    audited[cast]={'samples':45,'baselineContacts':[len(x) for x in base],
                  'newContactPairs':new,'posedSamples':len(posed)*5,
                  'newPosedContactPairs':[len(pairs) for pairs in posed_new],
                  'maxNormalizedDisplacement':max_move}
print(json.dumps(audited,indent=2))
if any(v for a in audited.values() for v in a['newContactPairs']+a['newPosedContactPairs']):sys.exit(1)

Path('src/rocketbox-hair-clearance.js').write_text('// Generated from both production GLBs by assets-src/talkinghead/alive-details/audit.py.\nexport const hairClearance='+json.dumps(masks,separators=(',',':'))+';\n')
