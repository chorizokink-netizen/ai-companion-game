# Male identity preset conditioning, v19

Restoring the actual preset weights in the animation runtime exposed
overly strong inherited male identity shapes. Blender reduces the four
non-neutral shapes by independently tuned amounts and attenuates the narrow
orbital zone more strongly. The young and narrow contours stay softer, the
angular face retains more cheekbone and jaw definition, and the mature
profile keeps its wider silhouette and visible age cues. Eye and lash
carriers receive corresponding factors.

Start from the fully corrected lip carrier, **before** identity conditioning:
the neutral and signed age/age-line targets, other signed sliders, blink
and speech keys, and all female data are unchanged. The mature calibration
from the isolated `Identity4` pass is reproduced exactly.

```sh
node assets-src/pack-mature-man-v19.mjs extract CORRECTED_MODELS/customization-v15.glb /tmp/v19-mature
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/condition_mature_man_v19.py -- /tmp/v19-mature
node assets-src/pack-mature-man-v19.mjs inject CORRECTED_MODELS/customization-v15.glb /tmp/v19-mature OUTPUT.glb
```

Only male `Identity1`–`Identity4` target data change in transport.
Blender retains the amended shape keys in `mature-male-v19.blend`.
