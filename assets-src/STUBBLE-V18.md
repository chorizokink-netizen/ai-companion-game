# Short directional stubble v18

The male face keeps its conforming, skinned `Male_Beard_V6` overlay and UVs.
V18 bakes several thousand **tapered hair strokes**, following the UV image of
the downward/outward growth direction on the shaped 3D proxy. Jittered
spacing and subpixel sampling keep the pattern consistent without repeated
black dots. A low-opacity uniform beard-zone shadow stays visible at small
phone sizes, while anatomical cheek, lip and neck exclusion masks create
the gradual fade to clean skin.

All mask and pigment work is authored in Blender and dedicated to the public
domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
No external texture is used. Screen materials keep the extra overlay matte.
The clean-shaven option still skips the overlay entirely.

```sh
node assets-src/pack-stubble-v16.mjs extract CORRECTED_MAN.glb /tmp/stubble-v18
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python assets-src/characters/stubble_v18.py -- /tmp/stubble-v18
node assets-src/pack-stubble-v18.mjs CORRECTED_MAN.glb /tmp/stubble-v18 OUTPUT_MAN.glb
```

The packaging step writes the Blender atlas as WebP, preserving every
position, normal, UV, skin weight, animation and morph accessor. Atlas
sizes are checked against the previous groom's budget at transport time.

Final fitted asset: 5,593 strokes, a 0.076 diffuse shadow peak, and 18,364
bytes for the 677 × 934 atlas. With the beard hidden, the atlas-only
before/after mobile captures were byte-identical.
