# Male vermilion, v19

The Blender mask follows the neutral outer wet margins and upper/lower
vermilion loops on the existing male MakeHuman UV chart. Its mirrored
shape remains attached to the actual lip topology through the signed
slider, identity changes, visemes and the five emotions. The inside mouth
and skin outside the lip border are excluded.

The packer transfers only the Blender-authored alpha chunk into the male
opaque WebP atlas; the existing CC0 source VP8 RGB payload is literally
unchanged. The shader reads that alpha as pigment coverage, not
transparency. The female skin atlas and finish are unchanged.

```sh
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python assets-src/characters/lip_vermilion_v19.py -- /tmp/v19-lip-mask.png
node assets-src/pack-lip-v19.mjs DEFORMING_MAN.glb /tmp/v19-lip-mask.png FINAL_MAN.glb
python assets-src/manifest-man-v18.py
```
