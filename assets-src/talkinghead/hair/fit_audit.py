"""Check intersections between rendered (posed) game meshes using Blender.
Run with: blender -b -t 2 -P assets-src/talkinghead/hair/fit_audit.py -- /path/to/fit-samples
The review script exports world-space triangles from the live renderer.
"""
import json
import sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_ray_tri

def bvh(part):
    points = [Vector(v) for v in part["vs"]]
    tris = [tuple(part["ix"][i:i+3]) for i in range(0, len(part["ix"]), 3)]
    index = BVHTree.FromPolygons(points, tris, all_triangles=True, epsilon=0.0)
    return index, points, tris

def segment_intersects(a, b, tri):
    vec = b - a
    length = vec.length
    if length < 1e-8:
        return False
    point = intersect_ray_tri(*tri, vec / length, a, True)
    return point is not None and 1e-6 < (point-a).dot(vec/length) < length-1e-6

def intersect(a, b):
    a_bvh, av, ai = a
    b_bvh, bv, bi = b
    hits = 0
    for i, j in a_bvh.overlap(b_bvh):
        ta, tb = [av[k] for k in ai[i]], [bv[k] for k in bi[j]]
        if any(segment_intersects(ta[k], ta[(k+1)%3], tb) or segment_intersects(tb[k], tb[(k+1)%3], ta) for k in range(3)):
            hits += 1
    return hits

reports = {}
for path in sorted(Path(sys.argv[sys.argv.index("--") + 1]).glob("*.json")):
    data = json.loads(path.read_text())
    hair, top, body = [[(part["name"], bvh(part)) for part in data[key]] for key in ("hair", "top", "arms")]
    if not hair or not top:
        raise ValueError(f"{path.name}: both meshes must be present")
    crossings = [{"hair": hn, "top": tn, "trianglePairs": n}
                 for hn, ht in hair for tn, tt in top + body
                 if (n := intersect(ht, tt))]
    reports[path.stem] = {"testedHairMeshes": len(hair), "testedTopMeshes": len(top),
                          "testedBodyMeshes": len(body), "crossings": crossings}
print(json.dumps(reports, indent=2))
if not reports or any(v["crossings"] for v in reports.values()):
    raise SystemExit(1)
