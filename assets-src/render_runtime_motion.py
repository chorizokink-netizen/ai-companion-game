import os,sys,bpy
from pathlib import Path
src=Path(__file__).parent
sys.path.insert(0,str(src))
import animate_companion as animation
args=sys.argv[sys.argv.index("--")+1:]
out=args[0]
gender=args[1] if len(args)>1 else "F"
gender_long="Female" if gender=="F" else "Male"
skin=[o for o in bpy.context.scene.objects if o.name.startswith("Skin_"+gender+"_")]
assert skin and any("Mouth_Open" in o.data.shape_keys.key_blocks for o in skin if o.data.shape_keys)
rig=next(m.object for m in skin[0].modifiers if m.type=="ARMATURE")
optional={gender_long+"_Brows",gender_long+"_Lashes",gender_long+"_Teeth"}.intersection(bpy.context.scene.objects.keys())
companions=[bpy.context.scene.objects[n] for n in optional]
arm,morphs=animation.install(rig,[o.data.shape_keys for o in skin+companions if o.data.shape_keys])
choices=dict(idle="home",talk="sweater",walk="sport",sit_sofa="home",
              watch_movie="home",cook="home",paint="sweater",board_game="formal",drink_tea="sweater",wave="sport")
hair = "Tied" if gender=="F" else "Crop"
def look(name):
    group=choices[name]
    allowed={gender_long+"_Eyes","Skin_"+gender+"_"+group,"Outfit_"+gender+"_"+group,"Hair_"+gender+"_"+hair}
    allowed.update(optional)
    missing=allowed.difference(bpy.context.scene.objects.keys())
    assert not missing, f"Required review geometry missing: {sorted(missing)}"
    for ob in bpy.context.scene.objects:
        if ob.type=="MESH":
            ob.hide_render=ob.name not in allowed
names=args[2].split(",") if len(args)>2 else None
animation.review(out,arm,morphs,names,render_threads=6,prepare_pose=look)
