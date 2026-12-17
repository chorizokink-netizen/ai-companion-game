"""Bake evaluated MetaHuman poses into a TalkingHead GLB (Blender 4.3+).
blender -b <aligned.blend> -t 4 --python-exit-code 1 --python scripts/metahuman/blender_bake.py -- --config <manifest.json> --out <raw.glb>
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

CONTRACT = json.loads(Path(__file__).with_name("contract.json").read_text())
NAMES = CONTRACT["arkit"] + CONTRACT["visemes"]


def coords(mesh):
    points = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", points)
    return points.reshape(-1, 3)


def evaluated_delta(mesh, target, scene, frames, name, matrix):
    scene.frame_set(frames[name])
    bpy.context.view_layer.update()
    posed = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    en = posed.to_mesh()
    try:
        if len(en.vertices) != len(target.data.vertices):
            raise ValueError(f"{target.name}/{name}: evaluated topology changed")
        if tuple(en.edges[0].vertices) != tuple(target.data.edges[0].vertices):
            raise ValueError(f"{target.name}/{name}: evaluated vertex order changed")
        if any(tuple(a.vertices) != tuple(b.vertices) for a, b in zip(en.polygons, target.data.polygons)):
            raise ValueError(f"{target.name}/{name}: evaluated polygon topology changed")
        return world(coords(en), matrix.inverted_safe() @ posed.matrix_world)
    finally:
        posed.to_mesh_clear()


def world(values, matrix):
    m = np.array(matrix, dtype=np.float64)
    return values @ m[:3, :3].T + m[:3, 3]


def obj_vertices(p):
    with p.open(encoding="utf-8-sig") as f:
        vertices = np.array([[float(x) for x in line.split()[1:4]]
                             for line in f if line.startswith("v ")], np.float64)
    if vertices.ndim != 2 or vertices.shape[1] != 3 or not np.isfinite(vertices).all():
        raise ValueError(f"Bad vertex data in {p}")
    return vertices


def close_vertex_ids(src, dest, tol, label):
    tree = KDTree(len(src))
    for i, v in enumerate(src):
        tree.insert(Vector(v), i)
    tree.balance()
    hits = [tree.find(Vector(v)) for v in dest]
    ids = np.array([hit[1] for hit in hits], dtype=np.intp)
    error = float(max(hit[2] for hit in hits))
    if error > tol:
        raise ValueError(f"{label}: neutral alignment mismatch {error:.6f} m (max {tol:.6f} m)")
    return ids, error


def snapshot_faces(spec, target, scene, folder, frames):
    neutral = coords(target.data).astype(np.float64)
    kind = spec.get("source", "timeline")
    poses, error = {}, 0
    if kind == "timeline":
        driver = bpy.data.objects[spec["object"]]
        base = evaluated_delta(driver, target, scene, frames, "neutral", target.matrix_world)
        error = float(np.max(np.linalg.norm(base - neutral, axis=1)))
        if error > spec.get("maxErrorMeters", .0008):
            raise ValueError(f"{target.name}: evaluated-neutral/Basis differ by {error:.5f} m; freeze neutral in staging first")
        for name in NAMES:
            poses[name] = evaluated_delta(driver, target, scene, frames, name, target.matrix_world) - base
    elif kind == "obj":
        cache = (folder / spec["cache"]).resolve()
        source_matrix = Matrix(spec["cacheToWorld"])
        convert = target.matrix_world.inverted_safe() @ source_matrix
        base = world(obj_vertices(cache / "neutral.obj"), convert)
        ids, error = close_vertex_ids(base, neutral, spec.get("maxErrorMeters", .0012), target.name)
        recipes = spec.get("visemeRecipes", {})
        if set(recipes) - set(CONTRACT["visemes"]):
            raise ValueError("Recipes may only create explicit viseme keys")
        for name in NAMES:
            file = cache / f"{name}.obj"
            if file.is_file():
                points = obj_vertices(file)
                if len(points) != len(base):
                    raise ValueError(f"{target.name}/{name}: OBJ cache topology changed")
                poses[name] = world(points, convert)[ids] - base[ids]
            elif name in recipes:
                terms = recipes[name]
                if not terms and name != "viseme_sil":
                    raise ValueError(f"Empty viseme recipe {name}")
                if set(terms) - set(CONTRACT["arkit"]) or any(not isinstance(w, (int, float))
                    or not math.isfinite(w) or not -1 <= w <= 1 for w in terms.values()):
                    raise ValueError(f"Invalid ARKit component or strength in {name}")
                poses[name] = sum((poses[k] * w for k, w in terms.items()), np.zeros_like(neutral))
            else:
                raise ValueError(f"Missing measured pose: {file}")
    else:
        raise ValueError(f"Unknown face sampling mode: {kind}")
    if not all(np.isfinite(arr).all() for arr in poses.values()):
        raise ValueError("Non-finite pose coordinates")
    # Keep lightly animated parts quiet, without materializing dense zeros.
    for arr in poses.values():
        arr[np.linalg.norm(arr, axis=1) < .00004] = 0
    return poses, error


def weights_at_vertex(x):
    return [(g.group, g.weight) for g in x.groups]


def make_donor(donor_objects, allowed):
    points, weights = [], []
    for obj in donor_objects:
        x = world(coords(obj.data), obj.matrix_world)
        names = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            w = {names[i]: value for i, value in weights_at_vertex(v)
                 if names[i] in allowed and value > 1e-5}
            if w:
                weights.append(w)
                points.append(x[v.index])
    if not points:
        raise ValueError("No matching donor skin weights")
    tree = KDTree(len(points))
    for i, p in enumerate(points):
        tree.insert(Vector(p), i)
    tree.balance()
    return tree, weights


def bind(obj, rig, mode, donor=None, max_dist=.085):
    for group in list(obj.vertex_groups):
        obj.vertex_groups.remove(group)
    groups = {}
    dist_max = 0
    for v in obj.data.vertices:
        if mode == "transfer":
            tree, weights = donor
            nearest = tree.find_n(obj.matrix_world @ v.co, 4)
            dist_max = max(dist_max, nearest[0][2])
            if nearest[0][2] > max_dist:
                raise ValueError(f"{obj.name}/{v.index} exceeds donor fit {max_dist} m; align in staging")
            accum = {}
            nearest = [nearest[0]] if nearest[0][2] < .00001 else nearest
            for _, i, d in nearest:
                for name, value in weights[i].items():
                    accum[name] = accum.get(name, 0) + value / max(d, .0001) ** 2
            top = sorted(accum.items(), key=lambda entry: -entry[1])[:4]
            total = sum(v for _, v in top)
            chosen = [(name, value / total) for name, value in top]
        else:
            chosen = [(mode, 1)]
        for name, weight in chosen:
            if name not in groups:
                groups[name] = obj.vertex_groups.new(name=name)
            groups[name].add([v.index], weight, "REPLACE")
    matrix = obj.matrix_world.copy()
    obj.parent = rig
    obj.matrix_world = matrix
    mod = obj.modifiers.new(name="TalkingHead bind", type="ARMATURE")
    mod.object = rig
    return dist_max


def create_shape_keys(obj, poses):
    base = coords(obj.data)
    obj.shape_key_add(name="Basis", from_mix=False)
    peak = {}
    for name in NAMES:
        delta = poses[name]
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", (base + delta).astype(np.float32).ravel())
        peak[name] = float(np.linalg.norm(delta, axis=1).max())
    return peak


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    args.config, args.out = args.config.resolve(), args.out.resolve()
    cfg = json.loads(args.config.read_text())
    scene = bpy.context.scene
    frames = cfg.get("frames", CONTRACT["frames"])
    if set(frames) != set(CONTRACT["frames"]) or len(set(frames.values())) != len(frames):
        raise ValueError("frames must map neutral + exact ARKit-52/Oculus-15 to distinct scene frames")
    if cfg["headLod"] not in (1, 2):
        raise ValueError("Use source head LOD1 or LOD2")
    donor_path = (args.config.parent / cfg["donor"]).resolve()
    src_names = [m["object"] for m in cfg["meshes"]]
    if len(set(src_names)) != len(src_names):
        raise ValueError("Source mesh names must be distinct")
    orig = {name: bpy.data.objects[name] for name in src_names}
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(donor_path), bone_heuristic="BLENDER")
    imported = set(bpy.data.objects) - before
    rigs = [obj for obj in imported if obj.type == "ARMATURE"]
    if len(rigs) != 1:
        raise ValueError("Expected one canonical TalkingHead bind rig")
    rig = rigs[0]
    rig.name = "Armature"
    if rig.name != "Armature" or rig.parent:
        raise ValueError("Rename any source object named Armature, and import donor as a root")
    rig.animation_data_clear()
    allowed = set(CONTRACT["bones"])
    if not allowed <= set(rig.data.bones.keys()):
        raise ValueError("Donor rig lacks canonical joints: " + str(sorted(allowed - set(rig.data.bones.keys()))))
    donor_objs = [o for o in imported if o.type == "MESH"]
    transfer_source = make_donor(donor_objs, allowed)
    peak = dict.fromkeys(NAMES, 0)
    result = []
    bind_outputs = []
    for spec in cfg["meshes"]:
        scene.frame_set(frames["neutral"])
        bpy.context.view_layer.update()
        driver = orig[spec["object"]]
        obj = bpy.data.objects.new(spec.get("name", driver.name + "_WEB"), driver.data.copy())
        scene.collection.objects.link(obj)
        obj.matrix_world = driver.matrix_world.copy()
        if obj.data.shape_keys:
            obj.shape_key_clear()
        if spec.get("morph", False):
            poses, error = snapshot_faces(spec, obj, scene, args.config.parent, frames)
            peaks = create_shape_keys(obj, poses)
            for name in NAMES:
                peak[name] = max(peak[name], peaks[name])
        else:
            error = None
        mode = spec.get("bind", "transfer")
        if mode != "transfer" and mode not in allowed:
            raise ValueError(f"Invalid bind joint {mode}")
        distance = bind(obj, rig, mode, transfer_source, spec.get("maxBindMeters", .085))
        bind_outputs.append(obj)
        result.append({"mesh": obj.name, "triangles": sum(len(p.vertices)-2 for p in obj.data.polygons),
                       "fitMaxM": distance, "neutralErrorM": error})
    # The silence key is deliberately neutral. No other empty stand-ins pass.
    missing = [k for k, v in peak.items() if v <= .00005 and k != "viseme_sil"]
    if missing:
        raise ValueError("No measurable motion for: " + ", ".join(missing))
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bind_outputs + [rig]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    scene.frame_set(frames["neutral"])
    args.out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(args.out), export_format="GLB", use_selection=True,
                              export_skins=True, export_animations=False, export_morph=True,
                              export_morph_normal=bool(cfg.get("morphNormals", False)),
                              export_morph_tangent=False, export_yup=True)
    report = {"headLod": cfg["headLod"], "meshes": result, "peakMorphMeters": peak,
              "bytesBeforePacking": args.out.stat().st_size}
    args.out.with_suffix(".bake.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()
