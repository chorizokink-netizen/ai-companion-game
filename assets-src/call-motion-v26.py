"""Original animation-only phone-call body loops for the common humanoid.

blender -b assets-src/characters/humanoid.blend -t 4 --python-exit-code 1 \
 --python assets-src/call-motion-v26.py -- /tmp/call-motion-v26
"""
from pathlib import Path
import math
import json
from mathutils import Vector
import sys
import bpy
from mathutils import Matrix

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from animate_companion import FPS,Rig,bump,s,c,_interpolation,_track

CLIPS={
    'call_listen':5.4,'call_speak':4.8,'call_nod':3.0,'call_mhm':3.0,
    'call_surprise':3.0,'call_think':3.6,'call_hair':3.6,'call_cheek':4.0,
    'call_hello':3.0,'call_bye':3.0,
}

def call(r,name,t,duration):
    r.reset()
    u=t/duration
    pulse=s(2*u)
    # Favor balanced, near-frontal framing. The locked soles remain on
    # their approved standing anchors while thoracic breathing moves.
    r.move('Hips',(.0018*s(u),.0014*s(2*u),-.026+.0012*pulse))
    r.additive('Hips',.9+.20*pulse,.32*s(u),.22*s(u))
    r.additive('Spine',.68+.37*pulse,-.38*s(u),-.34*s(u))
    nod=roll=yaw=0.
    roll=.62*s(u)+.20*s(2*u)
    yaw=.73*s(u)
    if name=='call_listen':
        nod=.35*s(2*u)
    elif name=='call_nod':
        nod=5.1*bump(t,.25,.54,.67,1.08)+2.35*bump(t,1.12,1.36,1.43,1.76)
    elif name=='call_mhm':
        nod=2.7*bump(t,.24,.68,.79,1.31)
        roll+=1.9*bump(t,.25,.72,1.12,1.70)
    elif name=='call_surprise':
        nod=-3.6*bump(t,.20,.53,.73,1.48)
    elif name in ('call_think','call_cheek'):
        w=bump(t,.20,.97,2.25,duration-.18)
        yaw+=(-5.4 if name=='call_think' else 1.0)*w
        roll+=(3.6 if name=='call_think' else 7.3)*w
        nod+=(2.3 if name=='call_think' else 2.8)*w
    elif name=='call_speak':
        nod=-.9*bump(t,1.07,1.46,1.61,1.96)+.92*bump(t,2.78,3.15,3.45,3.81)
    r.additive('Chest',.18+.28*pulse + (.13*bump(t,1.02,1.50,1.68,2.03) if name=='call_speak' else 0),.19*s(u),-.27*s(u))
    r.additive('Neck',-.24+.08*pulse+.26*nod,.29*roll,.28*yaw)
    r.additive('Head',-.55+.11*pulse+.74*nod,.71*roll,.72*yaw)
    wrist_errors=[];foot_errors=[]
    for k,j in r.sign.items():
        ankle=r.sole[k]
        goal=(ankle.x-j*.017,ankle.y+(.042 if j<0 else -.022),ankle.z)
        r.leg(k,goal,yaw=-j*5.)
        foot_errors.append((r.matrix(k+'_Foot').translation-Vector(goal)).length)
        rs=r.shoulder[k]
        low=Vector((j*(abs(rs.x)+.060),rs.y-.031+.004*s(u+j*.09),.505*r.h+.002*s(u)))
        goal=low
        direction=(j*.11,-.11,-.985)
        pole=(j*.415,.22,.975)
        w=0.
        curl=.19+.016*s(u+j*.11)
        spread=4.
        if k=='R' and name in ('call_hello','call_bye','call_hair','call_cheek'):
            wave=name in ('call_hello','call_bye')
            w=bump(t,.09,.75,1.78,duration-.18) if wave else bump(t,.20,1.04,2.38,duration-.24)
            if wave:
                flick=s((t-.72)*(2.1 if name=='call_hello' else 1.63))*w
                raised=Vector((j*(.105+.010*flick),-.075,1.475+(0 if name=='call_hello' else -.026)))
                direction=(j*(.12+.14*flick),-.13,.97)
                curl=.10;spread=10.
            elif name=='call_hair':
                sweep=s((t-1.10)*.57)*w
                raised=Vector((j*(.103+.006*sweep),-.028+.032*sweep,1.548))
                direction=(-j*.23,.16,.95)
                curl=.30;spread=6.
            else:
                raised=Vector((j*.094,-.090,1.435+.003*pulse))
                direction=(-j*.25,-.08,.96)
                curl=.32;spread=4.5
            goal=low.lerp(raised,w)
            direction=tuple(Vector((j*.11,-.11,-.985)).lerp(Vector(direction),w))
            elbow=(j*.47,-.40,.91) if name=='call_cheek' else (j*.38,.015,.83) if name=='call_hair' else (j*.44,-.13,.91)
            pole=tuple(Vector(pole).lerp(Vector(elbow),w))
        r.arm(k,goal,pole=pole,hand_dir=direction,twist=-j*5,clav=1.2+2*w)
        if w and name in ('call_hello','call_bye'):r.wave_palm(k,direction,w)
        if w and name=='call_cheek':r.wave_palm(k,direction,w*.47)
        r.fingers(k,.19*(1-w)+curl*w if w else curl,4*(1-w)+spread*w if w else spread)
        wrist_errors.append((r.matrix(k+'_Hand').translation-Vector(goal)).length)
    return wrist_errors,foot_errors,{'nodDegrees':nod,'nativeHeadTurnDeg':[roll,yaw]}

def run(out):
    scene=bpy.context.scene
    rig=next(o for o in scene.objects if o.type=='ARMATURE')
    rig.animation_data_clear()
    scene.render.fps=FPS;scene.frame_start=1
    r=Rig(rig);stats={}
    for name,dur in CLIPS.items():
        ad=rig.animation_data_create()
        action=bpy.data.actions.new(name);ad.action=action;ad.use_nla=False
        prev={};heads=[];shoulders=[];angles=[];we=[];fe=[]
        for i in range(round(FPS*dur)+1):
            t=i/FPS
            wr,ft,ang=call(r,name,t,dur);we+=wr;fe+=ft;angles.append(ang)
            heads.append(r.matrix('Head').translation.copy())
            shoulders.append([r.matrix(k+'_UpperArm').translation.copy() for k in ('L','R')])
            r.bake_frame(i+1,prev)
        _interpolation(action)
        slot=getattr(ad,'action_slot',None);ad.action=None;_track(rig,action,slot,name)
        stats[name]={'duration':dur,'headJointZRangeM':[round(fn(h.z for h in heads),5) for fn in (min,max)],
            'peakHeadTranslationMm':round(1000*max((x-heads[0]).length for x in heads),3),
            'peakShoulderTranslationMm':round(1000*max((x-shoulders[0][i]).length for row in shoulders for i,x in enumerate(row)),3),
            'headLoopErrorMm':round(1000*(heads[0]-heads[-1]).length,8),
            'maxFootLockErrorMm':round(1000*max(fe),4),'maxArmIKErrorMm':round(1000*max(we),4),
            'proofSeconds':2.08 if name=='call_listen' else 1.53}
    for b in rig.pose.bones:b.matrix_basis=Matrix.Identity(4)
    rig.animation_data.use_nla=True
    scene.frame_set(1)
    out.mkdir(parents=True,exist_ok=True)
    (out/'call-motion-v26.json').write_text(json.dumps(stats,indent=2)+'\n')
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=rig;rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/'call-motion-v26.raw.glb'),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=2,
        export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
        export_optimize_animation_keep_anim_object=False,export_extra_animations=True,export_extras=False)
    print(json.dumps(stats,indent=2))

if __name__=='__main__':run(Path(sys.argv[sys.argv.index('--')+1]).resolve())
