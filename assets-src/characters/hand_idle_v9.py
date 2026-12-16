"""Blender 4.3: anatomically separated hands and grounded idle loops.

Open assets-src/characters/humanoid.blend and run this script in background.
Shape and pose edits use existing CC0 mobile geometry and native Blender rigs.
The glTF transport helper only shuttles accessors and packs compression.
"""
import json
import sys
import math
from pathlib import Path
import numpy as np
import bpy
from mathutils import Matrix

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import animate_companion as previous

DT={'Float32Array':np.float32,'Uint32Array':np.uint32,'Uint16Array':np.uint16,'Uint8Array':np.uint8}
DIGITS=('Thumb','Index','Middle','Ring','Pinky')
CLIPS=('idle','sit_sofa','watch_movie')

def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-10)

def step(a,b,t):
    v=np.clip((t-a)/(b-a),0,1)
    return v*v*(3-2*v)

def read(directory,name,key,dtype,n):
    return np.fromfile(directory/f'{name}.{key}.bin',dtype=DT[dtype]).reshape(-1,n)

def write(directory,name,key,dtype,result):
    np.asarray(result,dtype=DT[dtype]).tofile(directory/f'{name}.{key}.new')

def adjust_normals(p,q,n,tris):
    # Recalculate actual displaced skin area in Blender's geometry coordinates,
    # retaining the shipped split normal smoothing for the untouched body.
    _,gx=np.unique(np.rint(p*1e5).astype(np.int32),axis=0,return_inverse=True)
    def loop_normals(points):
        tri=points[tris]
        faces=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        vert=np.zeros((np.max(gx)+1,3))
        for i in range(3):np.add.at(vert,gx[tris[:,i]],faces)
        return unit(vert)[gx]
    diff=loop_normals(q)-loop_normals(p)
    result=unit(n+diff)
    same=np.max(np.abs(diff),axis=1)<1.e-9
    result[same]=n[same]
    return result

def split_fingers(p,js,ws,joints):
    pp={j['name']:np.asarray(j['p']) for j in joints}
    jd={j['name']:i for i,j in enumerate(joints)}
    output=p.copy()
    for side in ('L','R'):
        key=lambda digit,n:side+'_'+digit+'_'+str(n)
        origin=pp[side+'_Hand']
        forward=unit(pp[key('Middle',1)]-origin)
        pinky=pp[key('Pinky',1)]-pp[key('Index',1)]
        lateral=unit(pinky-forward*np.dot(pinky,forward))
        # Wide near the fingertips, zero at the palm and knuckles. The middle
        # finger is the datum; the neighboring digits fan slowly away.
        widths={'Thumb':-.0022,'Index':-.0041,'Middle':-.0005,'Ring':.0028,'Pinky':.0050}
        for digit in DIGITS:
            base=pp[key(digit,1)]
            tip=pp[key(digit,3)]
            axis=unit(tip-base)
            from_knuckle=(p-base)@axis
            through_tip=np.linalg.norm(tip-base) + (.014 if digit=='Pinky' else .017)
            beyond=step(.004 if digit=='Thumb' else .008,through_tip,from_knuckle)
            influence=np.sum(np.isin(js,[jd[key(digit,n)] for n in (1,2,3)])*ws,axis=1)
            surface_weight=influence*beyond
            output+=(surface_weight*widths[digit])[:,None]*lateral
    return output

def sculpt_hands(directory,name,meta):
    arrays=meta['arrays']
    vv=lambda key,n=3:read(directory,name,key,arrays[key],n)
    p,n,tris=vv('POSITION'),vv('NORMAL'),vv('indices')
    j,w=vv('JOINTS_0',4),vv('WEIGHTS_0',4)
    if meta['jointWeightsNormalized']:w=w.astype(float)/np.iinfo(DT[arrays['WEIGHTS_0']]).max
    output=split_fingers(p,j,w,meta['joints'])
    normals=adjust_normals(p,output,n,tris)
    write(directory,name,'POSITION',arrays['POSITION'],output)
    write(directory,name,'NORMAL',arrays['NORMAL'],normals)
    shift=np.linalg.norm(output-p,axis=1)
    print(f'{directory.name}/{name}: {(shift>.00002).sum()} finger vertices; max {shift.max()*1000:.2f} mm')

def choreograph(r,name,t):
    from animate_companion import s,c,bump
    r.reset()
    # Relaxed quiet weight transfer, not a paced pendulum. Hips lead;
    # spine and shoulders settle a fraction later.
    sway=.77*s(t+.038)+.23*s(2*t+.27)
    breathe=.84*s(t+.175)+.16*s(2*t+.31)
    off=.70*s(t+.24)+.30*s(2*t+.42)
    seated=name!='idle'
    movie=name=='watch_movie'
    # Room rotates the actor toward the screen. The sofa still faces room +X,
    # so plant its two legs in the sofa frame and turn the torso/head back
    # toward the screen. Root/pelvis placement is deliberately unchanged.
    movie_cut=math.pi/2 - math.atan2(1.660,-2.284) if movie else 0.
    rot=math.degrees(movie_cut)
    def turned(point,amount=1.):
        x,y,z=point; cs=math.cos(movie_cut*amount); sn=math.sin(movie_cut*amount)
        return (cs*x-sn*y,sn*x+cs*y,z)
    if seated:
        r.move('Hips',(.0064*sway,.035+.0020*off,.44+.108 + .0013*breathe-r.pelvis.z))
        r.additive('Hips',1.8+.40*breathe,.65*off,.9*sway+rot)
        lean=-4.7 if movie else .65
        r.additive('Spine',lean+.44*breathe,.58*off,-.95*sway-rot*.33)
        r.additive('Chest',lean*.57+.61*breathe,-.66*off,1.20*sway-rot*.37)
    else:
        r.move('Hips',(.0131*sway+.0036,.0032*off,-.027+.0023*breathe))
        r.additive('Hips',.95+.37*breathe,.86*off,1.48*sway)
        r.additive('Spine',1.15+.56*breathe,-.62*off,-1.34*sway)
        r.additive('Chest',-.35+.84*breathe,.94*off,-.45*sway-.35)
    react=bump(t,.25,.38,.50,.66) if movie else 0
    for side,j in r.sign.items():
        ankle=r.sole[side]
        if seated:
            shift=.48 if movie else .43
            step_offset=(.018 if j<0 else -.013) if movie else (.055 if j<0 else -.029)
            foot=(ankle.x+j*.008,ankle.y-shift+step_offset,ankle.z)
            if movie:
                knee_pole=turned((j*max(abs(foot[0]),.15),-2,.35))
                r.solve(side+'_Thigh',side+'_Shin',side+'_Foot',turned(foot),knee_pole)
                r.constrain_world_orientation(side+'_Foot',previous.rot(0,0,-j*7+rot))
            else:
                r.leg(side,foot,yaw=-j*7)
            # Quiet wrists relaxed over their separate thighs; movie reaction
            # stays on the screen side of the sofa rather than hovering.
            phase=t+j*.13
            lift=react if movie and side=='R' else 0
            target=(j*(.142+.003*s(phase)), -.259-.021*lift+.004*c(phase),
                    .646+.0045*s(phase+.12)+.026*lift)
            pointing=(j*.12,-1,-.28+.28*lift)
            twist=-j*(12+4*breathe)
            clav=.38*s(phase+.20)
            curl=.110
            spread=6.7
        else:
            r.leg(side,(ankle.x-j*.017,ankle.y+(.045 if j<0 else -.030),ankle.z),yaw=-j*(7 if j>0 else 8))
            shoulder=r.shoulder[side]
            phase=t+j*.135
            # The relaxed forearms have clearance beside the trousers.
            # Aim each palm gently away from its thigh instead of inheriting
            # the inward rest wrist and sinking the middle digits into cloth.
            target=(j*(abs(shoulder.x)+.073+(.018 if j>0 else .004)+.0046*s(phase)),shoulder.y-.058-(.009 if j>0 else .002)+.009*s(phase+.35),
                    .486*r.h+(.007 if j>0 else -.004)+.0065*c(phase+.18))
            pointing=(j*.14,-.080,-1.0)
            twist=-j*(10+1.6*s(phase))
            clav=.56*breathe-.25*j*sway
            curl=.136
            spread=7.8
        if seated and pointing is not None and side=='R' and j<0:
            pointing=(-pointing[0],pointing[1],pointing[2])
            twist=-twist
        pole=None
        if movie:
            target=turned(target,.87)
            pointing=turned(pointing,.93)
            pole=turned((j*.46,r.shoulder[side].y+.22,r.h*.51),.48)
        r.arm(side,target,pole,pointing,twist,clav)
        r.fingers(side,curl,spread)
    if movie:head=(-7.7-1.10*react+.65*breathe,.81*off,1.78*sway-rot*.30)
    elif seated:head=(.55+.88*breathe,1.39*off,2.60*sway)
    else:head=(-.75+1.01*breathe,1.23*off,2.50*sway)
    r.additive('Neck',head[0]*.37,head[1]*.35,head[2]*.38)
    r.additive('Head',head[0]*.63,head[1]*.65,head[2]*.62)
    return {
        'hips':list(r.matrix('Hips').translation),
        'feet':{key:list(r.matrix(key+'_Foot').translation) for key in ('L','R')},
        'knees':{key:list(r.matrix(key+'_Shin').translation) for key in ('L','R')},
        'fingers':{key:list(r.matrix(key).translation) for hand in r.hand_bones.values() for key in hand}
    }

def bake_animation(work):
    armature=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    armature.animation_data_clear()
    scene=bpy.context.scene
    scene.render.fps=30
    scene.render.fps_base=1.
    rig=previous.Rig(armature)
    checks={}
    for name in CLIPS:
        frames=round(previous.CLIPS[name][0]*scene.render.fps)
        ad=armature.animation_data_create()
        ad.use_nla=False
        ad.action=bpy.data.actions.new(name)
        action=ad.action
        qprev={}
        sampled=[]
        for f in range(frames+1):
            t=f/frames if f!=frames else 0.
            sampled.append(choreograph(rig,name,t))
            rig.bake_frame(f+1,qprev)
        previous._interpolation(action)
        slot=getattr(ad,'action_slot',None)
        ad.action=None
        previous._track(armature,action,slot,name)
        def extent(points):
            p=np.asarray(points);return list(p.max(axis=0)-p.min(axis=0))
        checks[name]={
            'durationSeconds':frames/scene.render.fps,
            'hipsRangeMeters':extent([a['hips'] for a in sampled]),
            'feetRangeMeters':{side:extent([a['feet'][side] for a in sampled]) for side in ('L','R')},
            'firstFeetAndKneesLocalMeters':{**sampled[0]['feet'],**{key+'_knee':val for key,val in sampled[0]['knees'].items()}},
            'sampleFrames':len(sampled),
            'sameClosePose':sampled[0]==sampled[-1],
        }
    armature.animation_data.use_nla=True
    for p in armature.pose.bones:p.matrix_basis=Matrix.Identity(4)
    scene.frame_set(1)
    for o in bpy.context.selected_objects:o.select_set(False)
    armature.select_set(True)
    bpy.context.view_layer.objects.active=armature
    bpy.ops.export_scene.gltf(
        filepath=str(work/'standing-seated.glb'),export_format='GLB',use_selection=True,
        export_animations=True,export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,
        export_frame_range=False,export_force_sampling=True,export_frame_step=3,
        export_extra_animations=True,export_extras=True,export_draco_mesh_compression_enable=False,
    )
    (work/'hand-idle-v9-metrics.json').write_text(json.dumps(checks,indent=2))
    print(json.dumps(checks,indent=2),flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    work=Path(args[0]).resolve()
    for d in sorted(work.iterdir()):
        if not (d/'source.json').exists():continue
        for name,meta in json.loads((d/'source.json').read_text()).items():
            sculpt_hands(d,name,meta)
    bake_animation(work)
