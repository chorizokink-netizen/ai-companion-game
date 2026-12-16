"""Bake the approved sofa avatar skeleton reaching and petting the animated cat.
blender -b assets-src/characters/humanoid.blend --python pet-cat-v21.py -- CONTACT.json OUTPUT_DIR
"""
import importlib
import json
import math
from pathlib import Path
import sys
import bpy
from mathutils import Matrix, Vector as V

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from animate_companion import Rig, bump, ease, _interpolation, _track

scene=bpy.context.scene
film=importlib.import_module('movie-seat-v13')
tools=film.v10
DURATION=3.6
FPS=30
# Coordinates relative to the avatar's cinematic seat in Blender axes.
# Avatar [-2.470,.008,.840] and cat [-2.490,.441,.450], both yaw +pi/2.
CAT=V((.390,.020,.433))
args=sys.argv[sys.argv.index('--')+1:]
field=json.loads(Path(args[0]).read_text())['cat_purr']
out=Path(args[1])
out.mkdir(parents=True,exist_ok=True)

def back(y,t,x=-.02):
    f=int(round(t*FPS/3.))
    row=field[f%len(field)]['dorsal']
    values=[(v,z) for a,v,z in row if a==x and z is not None]
    for (a,e),(b,g) in zip(values,values[1:]):
        if a<=y<=b:
            q=(y-a)/(b-a)
            return e+q*(g-e),(g-e)/(b-a)
    return min(values,key=lambda v:abs(v[0]-y))[1],0.

def arm(r,side,wrist,d,normal,curl):
    j=r.sign[side]
    r.additive(side+'_Clavicle',0,-2.5*j,1.4*j)
    r.solve(side+'_UpperArm',side+'_Forearm',side+'_Hand',wrist,(j*.46,.055,.69),buffer=.005)
    hand=side+'_Hand'
    f=r.m[side+'_Middle_1'].translation-r.m[hand].translation
    w=r.m[side+'_Pinky_1'].translation-r.m[side+'_Index_1'].translation
    rest_n=f.cross(w).normalized()
    if rest_n.x*j>0:rest_n.negate()
    r._hinge(hand,d,normal,f,rest_n,0)
    r.fingers(side,curl,4.2)
    return r.matrix(hand).translation

def pose(r,t,sex):
    male=sex=='man';u=t/DURATION
    # Match the approved hip and ground contacts. There is no movie bowl.
    film.sofa_movie(r,t,DURATION,male)
    reach=bump(t,.30,.93,2.52,3.30)
    r.additive('Chest',(-3.2 if male else -4.1)+.42*math.sin(math.tau*u),7.*reach,3.7)
    r.additive('Neck',8+5.*reach,1.9*reach,15+20.*reach)
    r.additive('Head',14+9.*reach,.6*reach,20+21.*reach)
    # Right hand stays with the thigh, independently of the stroking hand.
    r_wrist=V((-.145,-.225,.663 if male else .646))
    arm(r,'R',r_wrist,V((-.018,-.93,-.365)),V((0,.365,-.93)),.14)
    rest=V((.152,-.227,.673 if male else .652))
    # Two relaxed strokes from the withers down the back, with a tiny
    # lift during reversal. Surface heights are sampled from skinned purr.
    p1=ease((t-.97)/.59)
    restart=ease((t-1.54)/.24)
    p2=ease((t-1.80)/.65)
    y=-.094+.164*(p1*(1.-restart)+p2)
    y=max(-.094,min(y,.070))
    z,dz=back(y,t)
    fur=CAT+V((-.020,y,z))
    lift=.033*bump(t,1.52,1.62,1.69,1.81)
    n=V((0,dz,-1)).normalized()
    d=V((.91,-.36,-.055));d=(d-n*d.dot(n)).normalized()
    REST_D=V((.022,-.969,-.249)).normalized()
    REST_N=V((0,.249,-.969)).normalized()
    reach_length=.076 if male else .069
    palm=fur-n*(.011 if male else .010)
    active=palm-d*reach_length+V((0,0,lift))
    wrist=rest.lerp(active,reach)
    direction=REST_D.lerp(d,reach)
    normal=REST_N.lerp(n,reach)
    actual=arm(r,'L',wrist,direction,normal,.15+.04*(1-reach))
    return {'frame':round(t*FPS),'reach':reach,'wristErrorMm':1000*(wrist-actual).length,
            'strokeY':y,'palmClearanceMm':1000*((actual+d*reach_length-fur).dot(-n))}

armature=next(o for o in scene.objects if o.type=='ARMATURE')
armature.animation_data_clear()
scene.render.fps=FPS
scene.frame_start=1
r=Rig(armature)
stats={}
for sex in ('woman','man'):
    name='pet_cat_'+sex
    ad=armature.animation_data_create()
    action=bpy.data.actions.new(name);ad.action=action;ad.use_nla=False
    q={};rows=[]
    for i in range(round(FPS*DURATION)+1):
        rows.append(pose(r,i/FPS,sex));r.bake_frame(i+1,q)
    _interpolation(action)
    slot=getattr(ad,'action_slot',None);ad.action=None;_track(armature,action,slot,name)
    contact=[x for x in rows if x['reach']>.99 and not 46<=x['frame']<=54]
    stats[sex]={'hand':'L_Hand','duration':DURATION,
                'maxWristErrorMm':round(max(x['wristErrorMm'] for x in rows),3),
                'contactFrames':len(contact),
                'skinToPalmCenterMinMaxMm':[round(f(x['palmClearanceMm'] for x in contact),3) for f in (min,max)],
                'strokeMeters':.164}
armature.animation_data.use_nla=True
for p in armature.pose.bones:p.matrix_basis=Matrix.Identity(4)
scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active=armature
armature.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'pet-cat-v21.glb'),export_format='GLB',use_selection=True,
    export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
    export_frame_range=False,export_force_sampling=True,export_frame_step=2,
    export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
    export_optimize_animation_keep_anim_object=False,export_extra_animations=True,export_extras=False)
(out/'pet-cat-v21.json').write_text(json.dumps(stats,indent=2)+'\n')
