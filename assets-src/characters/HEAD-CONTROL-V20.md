# v20: white-material MPFB2 control

The control is the unmodified body and stock eye-globe faces from the pinned
[MPFB2 v2.0.15 base OBJ](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/src/mpfb/data/3dobjs/base.obj),
licensed CC0 1.0. It has no male macro slider, modifier, face key or rig.
The second render uses the game's decoded male **bind coordinates**, with all
morphs off. Hair, brows, beard and textures are excluded from both renders.

```sh
ROOT=/tmp/white-v20
mkdir -p "$ROOT"
REV=f4f4f1ffa8203585730a7ce433b66738777ba168
curl -fL "https://raw.githubusercontent.com/makehumancommunity/mpfb2/$REV/src/mpfb/data/3dobjs/base.obj" -o "$ROOT/base.obj"
node assets-src/characters/extract-head-control-v19.mjs public/models/man.glb "$ROOT/man-v20.json"
HEAD_CONTROL_WHITE=1 blender -b --factory-startup -t 6 --python-exit-code 1 \
  --python assets-src/characters/head-control-v19.py -- \
  "$ROOT/base.obj" "$ROOT/man-v20.json" "$ROOT"
HEAD_CONTROL_WHITE=1 node assets-src/characters/crop-head-control-v19.mjs "$ROOT"
```

The Blender script validates the upstream SHA-256, applies the same white
material, camera, scale and light, and registers the control by a rigid
vertical translation to match eye height. The analytic surface check
compares first-hit front-view rays in the nose and mouth areas; it does not
fit or align either of those areas. Add the previous shipping-model JSON as
the final Blender argument for a v19 baseline with identical conditions.
