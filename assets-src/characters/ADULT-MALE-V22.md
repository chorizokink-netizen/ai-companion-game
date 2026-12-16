# Adult male fit, v22

The approved v20 clean MPFB2 nose, lips, eye globes, lid aperture and
blink geometry are fixed in place. The lower-face base is recast from
only core [MPFB2 v2.0.15](https://github.com/makehumancommunity/mpfb2/releases/tag/v2.0.15)
targets under [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.ASSETS.md).
`stock-adult-v22.json` pins the exact official target files, hashes and
weights. The stock square lower jaw, wider and slightly projected chin,
and cheekbones give the face adult proportions without editing the
eye openings. The existing fitted brow cards are widened around their
own arch, retaining the existing source alpha, tapered ends, color and UVs.

The same stock displacement is applied in Blender to the nude male,
all five fitted skins and registered beard surface; both sparse facial
carriers receive new rest anchors on that same surface. All existing
relative facial position keys are kept, except the dedicated older male
keys below. Normal deltas are reoriented only where the new rest surface
has moved. Women, skin colors, eyes, all textures and skeletal clips are
unchanged in this geometry pass. The stock young and older ages remain
their own independent controls rather than opposite strengths of one shape.

For age 45, the official head-age-positive target rises to 0.98. A small
extra official head-fat-increase component softens the cheek contour.
The Blender height atlas retains its UV chart, with a little stronger
short creases and locally silver temple strands. The release stores it as
`male-age-v22.webp` and requests it only at a positive male age.

## Replay

From repository root, `V21_MODELS` is the published v21 model directory,
`STOCK_TARGETS` is `src/mpfb/data/targets` within the pinned MPFB2 source,
and `REG` is the exact NPZ from the approved v20 graft ([provenance and
replay](MALE-GRAFT-V20.md)). The still-approved V21 model is not modified
in place.

```sh
WORK=/tmp/v22-adult
OUT=/tmp/v22-adult-out
AGE=/tmp/v22-age
node assets-src/rebase-adult-male-v22.mjs extract "$V21_MODELS" "$WORK"
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/adult_male_v22.py -- "$WORK" "$STOCK_TARGETS" "$REG"
node assets-src/rebase-adult-male-v22.mjs inject "$V21_MODELS" "$WORK" "$OUT"
node assets-src/pack-male-age-v21.mjs extract "$OUT/customization-v15.glb" "$AGE" "$OUT/man.glb"
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/male_age_v21.py -- "$AGE" --adult-v22
node assets-src/pack-male-age-v21.mjs inject "$OUT/customization-v15.glb" "$AGE" "$AGE/customization-v15.glb"
node assets-src/pack-male-age-v21.mjs atlas "$AGE/male-age-v21.png" "$AGE/male-age-v21.webp"
```

Use the eight staged GLBs from `OUT`, substituting the final optional face
GLB in `AGE` for the intermediate version. The final optional age texture
is also in `AGE`; copy it to `public/models/male-age-v22.webp`.
Refresh the manifest with `python assets-src/manifest-pet-v22.py` once the
cat asset is in place.
