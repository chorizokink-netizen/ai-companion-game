# V19: pristine MPFB2 control

The control is not the game's rig, a released character preset, or a male
macro target. Its only source is the **raw base mesh** shipped by MakeHuman
Community in [MPFB2 v2.0.15](https://github.com/makehumancommunity/mpfb2/releases/tag/v2.0.15)
at commit `f4f4f1ffa8203585730a7ce433b66738777ba168`. The [MPFB2 asset license](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.md)
expressly applies [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.ASSETS.md)
to the base geometry. No add-on program logic is used. It is the same
[vetted hm08 core geometry](https://static.makehumancommunity.org/mpfb/docs/assets/concept_basemesh_and_helpers.html)
shipped by the upstream MakeHuman source pinned elsewhere in this repo.

```sh
ROOT=/tmp/mpfb2-v19
mkdir -p "$ROOT"
REV=f4f4f1ffa8203585730a7ce433b66738777ba168
curl --fail --location "https://raw.githubusercontent.com/makehumancommunity/mpfb2/$REV/src/mpfb/data/3dobjs/base.obj" -o "$ROOT/base.obj"
node assets-src/characters/extract-head-control-v19.mjs public/models/man.glb "$ROOT/male.json"
blender -b --factory-startup -t 6 --python-exit-code 1 \
  --python assets-src/characters/head-control-v19.py -- \
  "$ROOT/base.obj" "$ROOT/male.json" "$ROOT/render"
node assets-src/characters/crop-head-control-v19.mjs "$ROOT/render"
```

The Blender script rejects any upstream file with a different SHA-256 than
`8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`.
Pass a fourth argument (the extraction made from the previous release) to
emit the v18 neutral clay render for regression review. The only visible
MPFB groups are unmodified body and stock eye-globe faces. The control has
zero shape keys, targets, rig, or geometry modifiers. Both head/bust views
use physically consistent units, a rigid height translation to align
eye centers, the same camera, matte clay and lamps. No hair, brow card,
painted lips, texture grain, or beard obscures surface geometry. These
are matched geometry studies, not substitutes for the production app
screenshots. Output provenance includes both actual source hashes, camera
dimensions, lamp positions, and measured front-face samples.
