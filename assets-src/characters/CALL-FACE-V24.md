# V24 high-resolution call detail

Call portraits have a selected-gender, optional 2048 × 2048 Blender-baked
linear-data atlas. The neutral skin/dyes, five fits per avatar, head rig,
age texture, and bitmaps in the regular actor GLBs are unchanged. The bake
matches the approved native UV surface point-for-point; it does not paint
any skin color or add geometry to the default model. Only the current
avatar's atlas is needed in a call.

| Channel | Meaning |
| --- | --- |
| R | Skin relief height, neutral 0.5. Sample on native `TEXCOORD_0` and use derivatives with a small physical height (about 0.2 mm for a full channel unit). |
| G | Low-frequency warmth strength on cheeks and nose. Apply modestly to the selected skin dye, not as a separate complexion. |
| B | Actual vermilion and weaker nose sheen mask. Mix roughness down locally, keeping skin matte. |
| A | Transparent fiber detail encoded as `0.25 + 0.75 * coverage`. Upper texture half at `(u, v * .5)` is brows; lower half at `(u, .5 + v * .5)` is eyelashes. Preserve the existing card outline and use this to modulate coverage. |

Use glTF UV orientation (`flipY=false` in Three.js), no sRGB transform and
straight alpha. The alpha floor preserves face RGB even outside fiber texels.
Face-only charts use three pixels of dilation at UV boundaries to avoid
filter seams. Male gloss follows the approved vermilion alpha already baked
into the stock skin; female gloss matches the fitted mouth. The Blender
script retains the original CC0 brow and eyelash silhouettes and adds fine
directional variation, not painted extensions. The output filenames are
`call-face-man-v24.webp` and `call-face-woman-v24.webp`.

## Sources and replay

New skin/detail art is original Blender work dedicated to
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The fitted
body chart and brow/lash bitmap inputs are the unchanged CC0 MakeHuman
assets documented in [the stock face notes](STOCK-FACE-V20.md) and
[the project license inventory](../LICENSES.md). No generated imagery,
third-party photos or new asset packs are used.

```sh
WORK=/tmp/call-face-v24
for s in man woman; do
  node assets-src/call-face-v24.mjs extract RELEASE_MODELS/$s.glb "$WORK/$s" "$s"
  blender -b --factory-startup --threads 3 --python-exit-code 1 \
    --python assets-src/characters/call_face_v24.py -- "$WORK/$s" "$s"
  node assets-src/call-face-v24.mjs pack "$WORK/$s" "$WORK/call-face-$s-v24.webp"
done
```

The Blender bake emits a replayable `.blend` with a packed image and a
coverage/format audit. The Node step transcodes losslessly to WebP
transport; it does not change channel values or resize texture detail.
