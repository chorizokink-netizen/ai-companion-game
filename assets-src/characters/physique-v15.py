"""Blender-authored physique field for fitted skin and every outfit.

Anthropometric sections are in the shipped glTF's metres (+Y up, +Z forward).
The same field is applied to *both* layers in rest space, before skinning.
No new geometry, texture, individual outfit download, or extra morph accessors
are needed. Use this file in Blender 4.x to apply or export that shared field.

    blender -b --python assets-src/characters/physique-v15.py -- export src/avatar-physique-profile.js
"""
import json
import math
import sys
from pathlib import Path
import bpy

# Height, transverse broadening, anterior/posterior broadening, sagittal center.
# The sculpt is deliberately asymmetric between the two bases and keeps the
# neck, fitted wrists, shoes, face and hair outside the edit.
SECTIONS={
    "woman": [
        [.57,0,0,.026],[.72,.035,.048,.025],[.84,.188,.169,.026],
        [.94,.264,.272,.037],[1.045,.292,.350,.043],[1.16,.233,.267,.041],
        [1.27,.144,.151,.035],[1.37,.076,.064,.030],[1.47,0,0,.025],
    ],
    "man": [
        [.57,0,0,.024],[.72,.029,.035,.021],[.84,.152,.156,.027],
        [.94,.232,.262,.043],[1.045,.296,.345,.055],[1.16,.269,.289,.065],
        [1.27,.178,.184,.062],[1.37,.087,.069,.045],[1.47,0,0,.035],
    ],
}
# Heel-to-high-thigh anchors. Use a medial fade so neither trouser leg migrates
# across the midline. We leave the front surface free to follow the same bend
# and knee joint as on the unmodified skeleton.
LEG={
    "woman": [.181,.098,.119,.125],
    "man": [.183,.104,.128,.130],
}
# Measured Blender joint-axis centers at wrist, elbow and shoulder.
# At the cuff/neck the arms fade to identity; body and sleeves use the identical
# map, including the panels that overlap the upper arm around the armpit.
ARM_AXIS=[[1.068,.477,.187],[1.197,.349,.019],[1.388,.179,.018]]
ARM={"woman":[.37,.020],"man":[.35,.019]}
STRENGTH={"lean":-.80,"standard":0.0,"full":1.0}

def smooth(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3.-2.*t)

def round_offset(v):
    return v/math.hypot(1.,v/.091)

def fit(x,y,z,gender,physique,outfit=None):
    w=STRENGTH[physique]
    if w==0 or y<=.13 or y>=1.47 or abs(x)>=.69:return (x,y,z)
    u=abs(x)
    rows=SECTIONS[gender]
    dx=dz=0.
    arm_gate=0.
    if y>1.077:
        a,b=ARM_AXIS[:2] if y<ARM_AXIS[1][0] else ARM_AXIS[1:]
        mix=min(1.,max(0.,(y-a[0])/(b[0]-a[0])))
        cx=a[1]+(b[1]-a[1])*mix
        cz=a[2]+(b[2]-a[2])*mix
        span=smooth(1.077,1.151,y)*(1.-smooth(1.419,1.47,y))
        arm_gate=span*smooth(cx-.151,cx-.049,u)*(1.-smooth(cx+.082,cx+.230,u))
        arm_gate*=1.-smooth(.096,.244,abs(z-cz))
        bulk,shift=ARM[gender]
        sign=1 if x>=0 else -1
        radial=bulk*(.62+.38*smooth(1.15,1.265,y))
        shoulder=smooth(1.218,1.327,y)*(1.-smooth(1.402,1.468,y))
        dx+=w*sign*(radial*round_offset(u-cx)+shift*shoulder)*arm_gate
        dz+=w*radial*round_offset(z-cz)*arm_gate
    if y>rows[0][0] and u<.425:
        i=next(i for i in range(len(rows)-1) if y<rows[i+1][0])
        a,b=rows[i],rows[i+1];mix=smooth(a[0],b[0],y)
        wx=a[1]+(b[1]-a[1])*mix
        wz=a[2]+(b[2]-a[2])*mix
        center=a[3]+(b[3]-a[3])*mix
        gate=(1.-smooth(.201,.425,u))
        dx+=w*x*wx*gate
        # Abdominal fullness is predominantly anterior. Preserve the
        # lower back/sofa contact envelope instead of pushing through it.
        sagittal=.21+.79*smooth(center-.055,center+.021,z)
        dz+=w*(z-center)*wz*gate*sagittal
    if y<.93 and u<.36:
        ankle,thigh,wide,deep=LEG[gender]
        t=smooth(.15,.83,y)
        center_x=(ankle+(thigh-ankle)*t)*(1 if x>=0 else -1)
        center_z=.032+.034*t
        gate=smooth(.010,.060,u)*(1.-smooth(.240,.36,u))
        leg=smooth(.13,.25,y)*(1.-smooth(.78,.93,y))
        thigh_gain=.58+.42*smooth(.43,.69,y)
        dx+=w*(x-center_x)*wide*leg*gate*thigh_gain
        dz+=w*(z-center_z)*deep*leg*gate*thigh_gain
    if gender=="man" and physique=="lean" and outfit=="Outfit_M_sport":
        ease=smooth(.267,.306,u)*(1.-smooth(.374,.430,u))
        ease*=smooth(1.238,1.278,y)*(1.-smooth(1.312,1.356,y))
        ease*=1.-smooth(.050,.094,abs(z))
        dx+=(1 if x>=0 else -1)*.0052*ease
    return (x+dx,y,z+dz)

def shape_vertices(obj,gender,physique):
    """Add an actual Blender shape key; compatible with the original Armature modifier."""
    if obj.data.shape_keys is None:obj.shape_key_add(name="Basis")
    basis=obj.data.shape_keys.key_blocks[0]
    target=obj.shape_key_add(name="Physique_"+physique,from_mix=False)
    for k,item in enumerate(basis.data):
        # Blender world basis for the shipped model: X right, −Y forward, Z up.
        x,z,y=item.co
        px,py,pz=fit(x,y,-z,gender,physique,obj.name.split(".")[0])
        target.data[k].co=(px,-pz,py)
    return target

def write_profile(path):
    body={"sections":SECTIONS,"leg":LEG,"armAxis":ARM_AXIS,"arm":ARM,"strengths":STRENGTH}
    data=json.dumps(body,separators=(',',':'),ensure_ascii=False)
    path.write_text("// Generated by Blender: assets-src/characters/physique-v15.py.\nexport const physiqueProfile = "+data+"\n")

if __name__=="__main__":
    args=sys.argv[sys.argv.index("--")+1:]
    if args[0]=="export":
        write_profile(Path(args[1]))
    elif args[0]=="shape":
        gender=args[1]
        for obj in bpy.context.selected_objects:
            if obj.type=="MESH":
                for p in ("lean","full"):shape_vertices(obj,gender,p)
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(args[2]).resolve()))
