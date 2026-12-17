"""Generate a small geometry-only test; never use for avatar comparison."""
import json
import sys
from pathlib import Path
import bpy

folder, donor = map(lambda value: Path(value).resolve(), sys.argv[sys.argv.index("--") + 1:])
folder.mkdir(parents=True, exist_ok=True)
contract = json.loads(Path(__file__).with_name("contract.json").read_text())
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
data = bpy.data.meshes.new("Fixture tetrahedron")
data.from_pydata([(-.05,-.08,1.58),(.05,-.08,1.58),(.04,-.10,1.65),(-.04,-.10,1.65),(.0,-.045,1.63)],
                 [], [(0,1,4),(1,2,4),(2,3,4),(3,0,4),(0,3,2,1)])
face = bpy.data.objects.new("Fixture",data)
bpy.context.scene.collection.objects.link(face)
face.shape_key_add(name="Basis")
for i,(name, frame) in enumerate(contract["frames"].items()):
    if name == "neutral":
        continue
    key=face.shape_key_add(name=name)
    if name != "viseme_sil":
        key.data[i%5].co[1] -= .001 + i * .00016
    for at,v in [(0,0), (frame-1,0), (frame,1), (frame+1,0)]:
        key.value=v
        key.keyframe_insert(data_path="value", frame=at)
bpy.context.scene.frame_set(0)
bpy.ops.wm.save_as_mainfile(filepath=str(folder / "aligned.blend"))
config={"headLod": 2, "donor": str(donor),
  "meshes":[{"object":"Fixture","name":"Fixture_Web_Face","morph":True,"bind":"Head"}]}
(folder / "fixture.json").write_text(json.dumps(config, indent=2))
# Deliberately reverse OBJ order relative to FBX/Basis, and exercise the explicit
# preview-recipe path for missing visemes. Geometry is a synthetic tetrahedron.
cache=folder / "obj-pose-cache"
cache.mkdir(exist_ok=True)
for name in ["neutral",*contract["arkit"]]:
    if name=="neutral":
        coordinates=[v.co.copy() for v in data.vertices]
    else:
        coordinates=[v.co.copy() for v in data.shape_keys.key_blocks[name].data]
    (cache / (name+".obj")).write_text("".join(f"v {v.x} {v.y} {v.z}\n" for v in reversed(coordinates)))
config["meshes"][0].update(source="obj",cache=str(cache),
    cacheToWorld=[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]],
    visemeRecipes=json.loads(Path(__file__).with_name("viseme-recipes.preview.json").read_text()))
(folder / "fixture-cache.json").write_text(json.dumps(config,indent=2))
