"""Re-bake the two cinema sit/rise handoffs against the measured v13 sofa.

blender -b assets-src/characters/humanoid.blend -t 3 --python-exit-code 1 \
    --python assets-src/locomotion-cinema-v13.py -- /tmp/v13-locomotion

Transport names and timing stay compatible with the approved v12 runtime.
Every non-cinema clip is baked from its unchanged v12 source and settings.
"""
from importlib import import_module
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
motion=import_module('locomotion-v12')
film=import_module('movie-seat-v13')

# Same clear place on the rug as v12: world X -1.950. The actor now sits
# on the center of the 690 mm cushion at X -2.470 facing +X.
motion.STANDOFF={**motion.STANDOFF,'movie':.520}
original_endpoint=motion.endpoint

def endpoint(r,role,male):
    if role=='movie':
        film.sofa_movie(r,0.,5.8,male)
    else:
        original_endpoint(r,role,male)

motion.endpoint=endpoint

if __name__=='__main__':
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
    motion.export(out)
    (out/'locomotion-skeleton-v12.glb').replace(out/'locomotion-skeleton-v13.glb')
    (out/'locomotion-metrics-v12.json').replace(out/'locomotion-metrics-v13.json')
