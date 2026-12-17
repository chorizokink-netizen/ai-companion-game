"""UE 5.6 editor: select disposable BP_<Name>, use Output Log Python.
py "C:/.../scripts/metahuman/ue/capture.py" "C:/private/mira-capture.json"
Config supports (1) current Sequencer frame map or (2) ARKit source AnimSequence + PoseAsset and optional keyed viseme clip.
"""
import json
import sys
from pathlib import Path
import unreal

HERE = Path(__file__).resolve().parent
CONTRACT = json.loads((HERE.parent / "contract.json").read_text())


def required_asset(path, cls):
    obj = unreal.load_asset(path)
    if not isinstance(obj, cls):
        raise ValueError(f"{path} not a {cls.__name__} asset")
    return obj


def sample_controller(settings, needed):
    kind = settings["mode"]
    if kind == "sequence":
        sequence_editor = unreal.LevelSequenceEditorBlueprintLibrary
        if not sequence_editor.get_current_level_sequence():
            raise ValueError("Open the calibration Level Sequence before running")
        frames = settings.get("frames", CONTRACT["frames"])
        missing = needed - frames.keys()
        if missing:
            raise ValueError(f"Missing Sequencer pose frames: {sorted(missing)}")
        return lambda tag, face, output: (
            sequence_editor.set_current_local_time(frames[tag]),
            unreal.MetaHumanPoseCapture.save_current_pose(face, settings["lod"], str(output))
        )[1]
    if kind != "clips":
        raise ValueError("mode must be sequence or clips")
    arkit = required_asset(settings["arkitClip"], unreal.AnimSequence)
    pose_asset = required_asset(settings["arkitPoseAsset"], unreal.PoseAsset)
    # Pose Asset generated from this exact clip; an unmatched key count or
    # unfamiliar pose names are hard errors, not an assumption about indices.
    pose_names = list(map(str, pose_asset.get_pose_names()))
    key_count = unreal.AnimationLibrary.get_num_keys(arkit)
    if len(pose_names) != key_count:
        raise ValueError(f"Pose/animation key count mismatch: {len(pose_names)} vs {key_count}")
    index = {name.casefold(): i for i, name in enumerate(pose_names)}
    if len(index) != len(pose_names):
        raise ValueError("Duplicate case-insensitive pose names")
    overrides = settings.get("names", {})
    timing = {}
    extras = settings.get("extraSamples", {})
    extra_clip = required_asset(settings["extraClip"], unreal.AnimSequence) if extras else None
    for target in needed:
        if target in extras:
            timing[target] = extra_clip, float(extras[target])
            continue
        name = overrides.get(target, target).casefold()
        if name not in index:
            raise ValueError(f"No source key for {target!r}; set names/extraSamples from the preview")
        timing[target] = arkit, unreal.AnimationLibrary.get_time_at_frame(arkit, index[name])

    def sample(tag, face, output):
        clip, t = timing[tag]
        return unreal.MetaHumanPoseCapture.save_clip_sample(face, clip, t, settings["lod"], str(output))
    return sample


def vertices(file):
    return [tuple(map(float, s.split()[1:4])) for s in file.read_text().splitlines() if s.startswith("v ")]


def main():
    if len(sys.argv) != 2:
        raise ValueError(__doc__)
    config = Path(sys.argv[1]).resolve()
    settings = json.loads(config.read_text())
    lod = settings["lod"]
    if lod not in (1, 2):
        raise ValueError("Use source LOD1 or LOD2")
    out = config.parent / settings["out"]
    if out.exists() and any(out.iterdir()):
        raise ValueError("Choose an empty private output directory")
    out.mkdir(parents=True, exist_ok=True)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_selected_level_actors()
    if len(actors) != 1:
        raise ValueError("Select exactly one disposable assembled MetaHuman Blueprint actor")
    components = actors[0].get_components_by_class(unreal.SkeletalMeshComponent)
    faces = [component for component in components
             if component.get_name().casefold() == settings.get("faceComponent", "Face").casefold()]
    if len(faces) != 1:
        raise ValueError(f"Face component is ambiguous; candidates: {[c.get_name() for c in components]}")
    if not hasattr(unreal, "MetaHumanPoseCapture"):
        raise ValueError("Build and enable the MetaHuman Pose Bake local editor plugin")
    face = faces[0]
    face.set_forced_lod(lod + 1)
    names = ["neutral", *CONTRACT["arkit"]]
    if not settings.get("arkitOnly", False):
        names += CONTRACT["visemes"]
    sampler = sample_controller(settings, set(names))
    count, audit, rest = None, {}, None
    for tag in names:
        file = out / (tag + ".obj")
        n = sampler(tag, face, file)
        if not n or count is not None and count != n:
            raise RuntimeError(f"No stable LOD {lod} snapshot for {tag}: {n} vertices (expected {count})")
        count = n
        positions = vertices(file)
        if tag == "neutral":
            rest = positions
            continue
        peak = max(sum((a-b)**2 for a,b in zip(p,r))**.5 for p,r in zip(positions,rest))
        audit[tag] = round(peak, 6)
        if tag != "viseme_sil" and peak < .005:
            raise RuntimeError(f"{tag}: evaluated pose is flat; inspect rig/LOD/clip before continuing")
    (out / "capture.json").write_text(json.dumps({"lod":lod,"vertexCount":count,"axis":"UE model-space centimeters",
                                               "peakDisplacementCm":audit}, indent=2))
    unreal.log(f"MetaHuman pose cache ready: {out} ({count} render vertices x {len(names)})")


main()
