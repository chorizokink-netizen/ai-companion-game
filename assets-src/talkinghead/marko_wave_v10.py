"""Blender-authored, rig-specific open hand for the in-call greeting.

Calibrate wrist/finger bind axes to the existing right-hand-up template.
Original joint centers, mesh vertices, nails and skin weights stay in place.
No runtime gesture changes are required.
"""
import json
import struct
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

# World orientation of the fitted forearm from the neutral, straight-ahead
# in-game v9 greeting on this rig. Use the existing portrait arm fit and
# reference only its wrist parent; no capture transform is built into the rig.
FITTED_FOREARM_XYZW = (-0.216776509,0.526603302,0.012247703,0.821916602)
LEGACY_WAVE = {
    "RightHand": (0.501868, -0.608407, 0.256871),
    "RightHandThumb1": (0.745, 0.526, -0.604),
    "RightHandThumb2": (-0.107, 0.01, 0.142),
    "RightHandThumb3": (0, -0.001, 0),
    "RightHandIndex1": (-0.126, 0.035, 0.087),
    "RightHandIndex2": (0.255, -0.007, 0.085),
    "RightHandIndex3": (0, 0, 0),
    "RightHandMiddle1": (-0.019, 0.128, 0.082),
    "RightHandMiddle2": (0.233, -0.019, 0.074),
    "RightHandMiddle3": (0, 0, 0),
    "RightHandRing1": (0.005, 0.241, 0.122),
    "RightHandRing2": (0.261, -0.021, 0.076),
    "RightHandRing3": (0, 0, 0),
    "RightHandPinky1": (0.059, 0.336, 0.2),
    "RightHandPinky2": (0.153, -0.019, -0.001),
    "RightHandPinky3": (0, 0, 0),
}
FINGERS = {
    # (outward spread, slight forward flex at each phalanx)
    "Index": (.13, (.028,.050,.077)),
    "Middle": (.015, (.020,.037,.060)),
    "Ring": (-.105, (.030,.051,.081)),
    "Pinky": (-.235, (.047,.079,.102)),
}


def xyz(q):
    # Three uses intrinsic XYZ, equivalent to Blender's named ZYX order.
    return [round(float(c),6) for c in q.to_euler("ZYX")]


def gltf_quaternion(seq):
    x,y,z,w=seq
    return Quaternion((w,x,y,z))


def palm_frame(up, across):
    up=up.normalized()
    across=(across-up*up.dot(across)).normalized()
    forward=across.cross(up)
    return Matrix((across,up,forward)).transposed()


def apply_marko_wave(arm, source):
    with open(source,"rb") as f:
        header=f.read(20)
        doc=json.loads(f.read(struct.unpack_from("<I",header,12)[0]))
    nodes={n["name"]:n for n in doc["nodes"] if n.get("name","").startswith("RightHand")}
    def offset(name):
        return Vector(nodes[name]["translation"])
    def rest(name):
        return gltf_quaternion(nodes[name].get("rotation",(0,0,0,1)))
    ip=offset("RightHandIndex1")
    mp=offset("RightHandMiddle1")
    pp=offset("RightHandPinky1")
    local=palm_frame(mp,ip-pp)
    # The palm faces the caller and follows the raised forearm naturally.
    target=palm_frame(Vector((-.22,1,-.055)),Vector((1,.14,.08)))
    world=(target@local.transposed()).to_quaternion()
    forearm=gltf_quaternion(FITTED_FOREARM_XYZW)
    pose={"RightHand":xyz(forearm.inverted()@world)}
    for finger in (*FINGERS,"Thumb"):
        parent=Quaternion()
        for i in range(1,4):
            name="RightHand"+finger+str(i)
            child="RightHand"+finger+str(i+1)
            q=rest(name)
            if finger=="Thumb":
                # Opposition remains distinct; do not extend the thumb into
                # the index finger or force all four digits into one plane.
                wanted=[(.70,.71,.12),(.65,.75,.12),(.61,.78,.11)][i-1]
            else:
                spread,flex=FINGERS[finger]
                wanted=(spread,1,flex[i-1])
            target_local=parent.inverted()@(local@Vector(wanted).normalized())
            current=(q@offset(child)).normalized()
            q=current.rotation_difference(target_local)@q
            pose[name]=xyz(q)
            parent=parent@q
    # The engine uses absolute local joint rotations. At its unchanged
    # greeting keyframe, L is the original template and D is our Blender
    # pose. Wnew = Wold * inverse(D) * L gives the desired deformation
    # L * inverse(Wnew) = D * inverse(Wold), with the same bind centers.
    desired={}; legacy={}
    bpy.context.view_layer.objects.active=arm
    bpy.ops.object.mode_set(mode="EDIT")
    edits=arm.data.edit_bones
    original={b.name:(b.matrix.copy(),b.length,b.head.copy()) for b in edits}
    for name in sorted(pose,key=lambda n:(len(n),n)):
        bone=edits[name]
        parent=bone.parent.name
        desired[name]=desired.get(parent,Quaternion())@Euler(pose[name],"ZYX").to_quaternion()
        legacy[name]=legacy.get(parent,Quaternion())@Euler(LEGACY_WAVE[name],"ZYX").to_quaternion()
        correction=desired[name].inverted()@legacy[name]
        rest,length,_=original[name]
        bone.matrix=rest@correction.to_matrix().to_4x4()
        bone.length=length
    max_center_shift=max((bone.head-original[bone.name][2]).length for bone in edits)
    assert max_center_shift<1e-5, max_center_shift
    bpy.ops.object.mode_set(mode="OBJECT")
    return {"recalibratedRightHandBones":len(pose),"maxBindCenterShiftMm":round(max_center_shift*1000,4),
            "restMeshUnchanged":True,"runtimePoseUnchanged":True}
