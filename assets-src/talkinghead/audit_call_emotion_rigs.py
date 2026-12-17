"""Check actual Blender shape-key deformation for each calibrated emotion."""
import json, math, sys
from pathlib import Path
import bpy

directory = Path(sys.argv[sys.argv.index('--') + 1])
states = json.loads((directory / 'weights.json').read_text())
result = {}
for cast in ('mira', 'marko'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(directory / (cast + '.glb')), merge_vertices=False)
    head = next(o for o in bpy.data.objects if o.type == 'MESH'
                and o.data.shape_keys and any(s.material and s.material.name == 'Rocketbox_Head'
                for s in o.material_slots))
    keys = head.data.shape_keys.key_blocks
    present = {k.name for k in keys}
    missing = {name for state in states.values() for name, value in state.items() if value and name not in present}
    assert not missing, (cast, missing)
    def world_positions():
        graph = bpy.context.evaluated_depsgraph_get()
        evaluated = head.evaluated_get(graph)
        return [evaluated.matrix_world @ v.co for v in evaluated.data.vertices]
    neutral = world_positions()
    result[cast] = {'shapeChannels': sorted({k for d in states.values() for k, v in d.items() if v}), 'states': {}}
    for state, morphs in states.items():
        for name, value in morphs.items():
            if name in present:
                assert 0 <= value <= .4
                keys[name].value = value
        bpy.context.view_layer.update()
        distances = [(v - ref).length * 1000 for v, ref in zip(world_positions(), neutral)]
        assert all(map(math.isfinite, distances))
        moved = sum(d > .12 for d in distances)
        peak = max(distances)
        assert moved >= 4 and .20 < peak < 12, (cast, state, moved, peak)
        result[cast]['states'][state] = {'verticesOver012mm': moved, 'peakMm': round(peak, 3)}
        for name in morphs.keys() & present:
            keys[name].value = 0
        bpy.context.view_layer.update()
print('EMOTION_AUDIT=' + json.dumps(result))
