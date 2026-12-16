"""Bake the synchronized v22 human stroke against evaluated skins.

blender -b assets-src/characters/humanoid.blend --python pet-cat-v22.py -- \
    CAT-SURFACES.json FITTED-PALMS.json OUTPUT-DIR
"""
from importlib import import_module
import json,math,sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix,Vector as V
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from animate_companion import Rig,bump,_interpolation,_track
from cat_timing_v22 import DURATION,FIRST,SECOND,ease,reaction
film=import_module('movie-seat-v13')

FPS=30
CAT=V((.390,.020,.433))
args=sys.argv[sys.argv.index('--')+1:]
field=json.loads(Path(args[0]).read_text())['cat_petting']
fit=json.loads(Path(args[1]).read_text())
out=Path(args[2]);out.mkdir(parents=True,exist_ok=True)

def arm(r,side,wrist,d,normal,curl,skin=None):
    j=r.sign[side]
    r.additive(side+'_Clavicle',0,-2.5*j,1.4*j)
    r.solve(side+'_UpperArm',side+'_Forearm',side+'_Hand',wrist,(j*.46,.055,.69),buffer=.005)
    k=side+'_Hand';p=r.m[k].translation
    f=r.m[side+'_Middle_1'].translation-p
    w=r.m[side+'_Pinky_1'].translation-r.m[side+'_Index_1'].translation
    rn=f.cross(w).normalized()
    if rn.x*j>0:rn.negate()
    if skin is not None:f,rn=skin.d,skin.n
    r._hinge(k,d,normal,f,rn,0)
    r.fingers(side,curl,3.8)
    return r.matrix(k).translation

class Surface:
    def __init__(self,row):
        g=row['grid'];self.x=g['x0'];self.y=g['y0'];self.s=g['step']
        self.z=np.asarray(g['z'],dtype=float).reshape(g['ny'],g['nx'])
    def top(self,x,y):
        u=(x-self.x)/self.s;v=(y-self.y)/self.s
        i,j=int(math.floor(u)),int(math.floor(v))
        if i<0 or j<0 or i+1>=self.z.shape[1] or j+1>=self.z.shape[0]:return None
        a=self.z[j:j+2,i:i+2]
        if not np.all(np.isfinite(a)):return None
        u-=i;v-=j
        return float((a[0,0]*(1-u)+a[0,1]*u)*(1-v)+(a[1,0]*(1-u)+a[1,1]*u)*v)
    def height_normal(self,x,y):
        mid=self.top(x,y)
        if mid is None:raise ValueError('Missing actual dorsal surface')
        h=.023
        px=self.top(x+h,y);mx=self.top(x-h,y)
        py=self.top(x,y+h);my=self.top(x,y-h)
        gx=(px-mx)/(2*h) if px is not None and mx is not None else 0
        gy=(py-my)/(2*h) if py is not None and my is not None else 0
        return mid,V((gx,gy,-1)).normalized()

class HandSkin:
    def __init__(self,r,data):
        hand=r.m['L_Hand'].translation
        f=(r.m['L_Middle_1'].translation-hand).normalized()
        w=(r.m['L_Pinky_1'].translation-r.m['L_Index_1'].translation).normalized()
        n=f.cross(w).normalized()
        if n.x*r.sign['L']>0:n.negate()
        measured=[]
        for row in data:
            x,y,z=row['p'];p=V((x,-z,y))
            influences=[(k,w) for k,w in row['w'] if k in r.b]
            ws=sum(w for k,w in influences)
            measured.append((p,[(k,w/ws,r.m[k].inverted()@p) for k,w in influences],dict(influences).get('L_Hand',0)))
        cloud=np.array([list(p) for p,j,hw in measured if hw>.83])
        center=V(np.median(cloud,axis=0))
        v=np.linalg.eigh(np.cov(cloud.T))[1][:,0];measured_n=V(v)
        if measured_n.dot(n)<0:measured_n.negate()
        # Align the real palm plane, not the angle of a neighboring
        # phalanx joint in the older animation-authoring bind skeleton.
        self.n=measured_n.normalized()
        self.d=(f-self.n*f.dot(self.n)).normalized()
        self.w=self.n.cross(self.d).normalized()
        offsets=[((p-center).dot(self.n),p) for p,j,hw in measured if hw>.74 and
                  abs((p-center).dot(self.d))<.037 and abs((p-center).dot(self.w))<.025]
        threshold=float(np.percentile([a for a,p in offsets],58))
        self.rows=[]
        pads=[]
        for p,inf,hw in measured:
            o=p-center
            is_pad=hw>.74 and abs(o.dot(self.d))<.037 and abs(o.dot(self.w))<.025 and o.dot(self.n)>=threshold
            if is_pad:pads.append(list(p))
            self.rows.append((inf,is_pad))
        self.joints={k for row,_ in self.rows for k,_,_ in row}
        self.palm_count=len(pads)
        if self.palm_count<8:raise ValueError('Too few palm skin vertices')
        pad=V(np.median(pads,axis=0))-hand
        self.reach=pad.dot(self.d);self.side=pad.dot(self.w);self.thick=pad.dot(self.n)
    def gaps(self,r,surface):
        mat={k:r.matrix(k) for k in self.joints}
        pairs=[[],[]]
        for inf,palm in self.rows:
            p=sum(((mat[k]@local)*w for k,w,local in inf),V((0,0,0)))-CAT
            z=surface.top(p.x,p.y)
            if z is None:continue
            gap=p.z-z
            pairs[0].append(gap)
            if palm:pairs[1].append(gap)
        return pairs

def pose(r,t,sex,skin):
    male=sex=='man';u=t/DURATION
    film.sofa_movie(r,t,DURATION,male)
    reach=bump(t,.30,.93,2.52,3.30)
    r.additive('Chest',(-3.2 if male else -4.1)+.42*math.sin(math.tau*u),7.*reach,3.7)
    r.additive('Neck',8+5.*reach,1.9*reach,15+20.*reach)
    r.additive('Head',14+9.*reach,.6*reach,20+21.*reach)
    arm(r,'R',V((-.145,-.225,.663 if male else .646)),V((-.018,-.93,-.365)),V((0,.365,-.93)),.14)
    rest=V((.152,-.227,.673 if male else .652))
    u1=ease((t-FIRST[0])/(FIRST[1]-FIRST[0]))
    back=ease((t-1.54)/.29)
    u2=ease((t-SECOND[0])/(SECOND[1]-SECOND[0]))
    y=-.060+.125*min(1.,u1*(1.-back)+u2)
    x=-.006+.012*math.sin(math.pi*max(u1*(1.-back),u2))
    lift=.024*bump(t,1.53,1.63,1.72,1.83)
    surface=Surface(field[min(len(field)-1,int(round(t*FPS)))])
    z,n=surface.height_normal(x,y)
    fur=CAT+V((x,y,z))
    yaw=.56*bump(y,-.010,.012,.045,.080) if male else 0.0; d=V((.20+yaw,.978-.53*yaw,0.));d=(d-n*d.dot(n)).normalized()
    d=(d-.32*n).normalized()
    n=(n-d*n.dot(d)).normalized()
    rest_dir=V((.022,-.969,-.249)).normalized()
    rest_n=V((0,.249,-.969)).normalized()
    palm=fur-n*(skin.thick+.002)
    active=palm-d*skin.reach-n.cross(d).normalized()*skin.side+V((0,0,lift))
    wrist=rest.lerp(active,reach)
    direction=rest_dir.lerp(d,reach)
    normal=rest_n.lerp(n,reach)
    hand_curl=.045+.105*(1.-reach)
    actual=arm(r,'L',wrist,direction,normal,hand_curl,skin)
    active_touch=reach>.985 and lift<.003 and (
        FIRST[0]<=t<=FIRST[1] or SECOND[0]<=t<=SECOND[1])
    amin,pmin,contacts=None,None,0
    if reach>.80:
        # Project the *actual* posed fitted hand skin, matching palm
        # support while all finger vertices stay above the curved dorsal skin.
        for _ in range(2):
            all_gap,pad_gap=skin.gaps(r,surface)
            if not all_gap or not pad_gap:break
            amin=min(all_gap);pmin=min(pad_gap)
            delta=max(.0006+lift-amin,.0008+lift-pmin)
            if reach<.985:delta=max(0.,delta)
            if abs(delta)<.00025:break
            wrist.z+=delta
            actual=arm(r,'L',wrist,direction,normal,hand_curl,skin)
        all_gap,pad_gap=skin.gaps(r,surface)
        amin=min(all_gap) if all_gap else None
        pmin=min(pad_gap) if pad_gap else None
        contacts=sum(-.002<=g<=.004 for g in pad_gap)
    return {'frame':round(t*FPS),'reach':reach,'wristErrorMm':1000*(wrist-actual).length,
            'strokeY':y,'arch':reaction(t),'contact':active_touch,
            'palmGapMm':None if pmin is None else round(pmin*1000,3),
            'minHandGapMm':None if amin is None else round(amin*1000,3),
            'palmContactVertices':contacts}

scene=bpy.context.scene
armature=next(o for o in scene.objects if o.type=='ARMATURE')
armature.animation_data_clear();scene.render.fps=FPS;scene.frame_start=1
r=Rig(armature);stats={}
for sex in ('woman','man'):
    name='pet_cat_'+sex
    ad=armature.animation_data_create()
    action=bpy.data.actions.new(name);ad.action=action;ad.use_nla=False
    q={};rows=[];skin=HandSkin(r,fit[sex])
    for i in range(round(FPS*DURATION)+1):
        rows.append(pose(r,i/FPS,sex,skin));r.bake_frame(i+1,q)
    _interpolation(action)
    slot=getattr(ad,'action_slot',None);ad.action=None;_track(armature,action,slot,name)
    contact=[x for x in rows if x['contact']]
    stats[sex]={'hand':'L_Hand','duration':DURATION,'palmSkinSampleCount':skin.palm_count,
                'palmReachMm':round(skin.reach*1000,3),'palmPadThicknessMm':round(skin.thick*1000,3),
                'maxWristErrorMm':round(max(x['wristErrorMm'] for x in rows),3),
                'contactFrames':len(contact),
                'allContactFramesWithPalmWithin4Mm':all(x['palmContactVertices']>0 for x in contact),
                'minMaxPalmGapMm':[round(f(x['palmGapMm'] for x in contact if x['palmGapMm'] is not None),3) for f in (min,max)],
                'minHandGapMm':round(min(x['minHandGapMm'] for x in contact if x['minHandGapMm'] is not None),3),
                'strokeMeters':.125,'frames':rows}
armature.animation_data.use_nla=True
for p in armature.pose.bones:p.matrix_basis=Matrix.Identity(4)
scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active=armature;armature.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'pet-cat-v22.glb'),export_format='GLB',use_selection=True,
    export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
    export_frame_range=False,export_force_sampling=True,export_frame_step=1,
    export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
    export_optimize_animation_keep_anim_object=False,export_extra_animations=True,export_extras=False)
(out/'pet-cat-v22.json').write_text(json.dumps(stats,indent=2)+'\n')
