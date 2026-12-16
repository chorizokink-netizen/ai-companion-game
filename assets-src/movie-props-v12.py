"""Refit the existing v11 wool throw; popcorn and bowl are unchanged.

  blender -b -t 3 --python assets-src/movie-props-v12.py -- /tmp/movie-v12
"""
import sys
import bpy
from pathlib import Path
sys.dont_write_bytecode=True
from importlib.util import spec_from_file_location,module_from_spec

def movie():
    here=Path(__file__).resolve().parent
    spec=spec_from_file_location('props_v10',here/'build-activities-v10.py')
    props=module_from_spec(spec);spec.loader.exec_module(props)
    props.movie()
    # Wrap the fringe around the more deeply seated character's shins.
    # Only the knee/front portion extends forward; the rear stays on the lap.
    for name in ('Woven checked wool lap blanket','Hand-knotted blanket selvedge fringe'):
        ob=bpy.data.objects[name]
        for vertex in ob.data.vertices:
            co=vertex.co
            forward=max(0.,min(1.,(-co.y-.147)/.400))
            co.y-=.036*forward**2
            # The dropped knee surface follows the new upper leg calibration.
            co.z-=.006*forward*(1-forward)
    return bpy.data.objects['MovieBlanket']

if __name__=='__main__':
    out=Path(sys.argv[sys.argv.index('--')+1]);out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    movie()
    bpy.ops.export_scene.gltf(filepath=str(out/'movie-v12.glb'),export_format='GLB',export_animations=False,export_yup=True)
