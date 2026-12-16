# Male age detail, v21

The v20 neutral male body, rig, eye placement, groom, stubble geometry
and skin colors are untouched. The male optional carrier reweights
only its existing three official MPFB2 age shapes. The positive and
negative head-age controls are now 0.86 and 0.66 of their original
official targets, respectively; the approved positive stock eye-bag and
laugh-line combination is multiplied by 1.55. All other sliders,
identities, bindings, and female streams keep their exact released data.
The source is [MPFB2 v2.0.15](https://github.com/makehumancommunity/mpfb2/releases/tag/v2.0.15),
under [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.ASSETS.md),
using the [v20 target hashes](stock-mpfb2-face-v20.json).

Blender authored a separate 512×512 age detail data atlas. Its red
channel is a height-only bake in the male skin UV chart for subtle eye
corner and nasolabial normals. Its green channel records soft temple
graying in a cylindrical scalp chart; blue controls aging in existing
stubble fibers without adding coverage or dots to the skin. Neutral and
younger men do not request the atlas. Female shading is unchanged, and
clean shaving still hides the entire beard surface. The PNG and shape
keys can be regenerated in Blender; WebP is lossless transport.

```sh
WORK=/tmp/v21-male-age
node assets-src/pack-male-age-v21.mjs extract RELEASE_V20/public/models/customization-v15.glb "$WORK" RELEASE_V20/public/models/man.glb
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/male_age_v21.py -- "$WORK"
node assets-src/pack-male-age-v21.mjs inject RELEASE_V20/public/models/customization-v15.glb "$WORK" "$WORK/customization-v15.glb"
node assets-src/pack-male-age-v21.mjs atlas "$WORK/male-age-v21.png" "$WORK/male-age-v21.webp"
```

Record the two output hashes and the age-atlas path in the model
manifest. `male-age-v21.blend` contains the exact Blender replay state;
`age-audit.json` reports per-shape maxima and atlas coverage. The male
base GLB and female files are not included in this replacement pass.
