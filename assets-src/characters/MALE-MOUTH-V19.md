# Male lip shape keys, v19

The neutral UV-registered donor is the input, not modified here. Its measured
upper and lower wet-margin vertices define the opening curve. Both sides
receive the same anatomical fields for articulation and volume; corners
move with both lips and no part of the face is pinned to one control point.
The near-lip changes taper into the still working jaw hinge. The signed
`CustomLips` key changes the outer vermilion and fullness while leaving the
slit fixed. The five performance shapes keep their exact non-lip expression
data, and the five male wardrobe skin cuts share the sculpt. Inner-ring
triangle checks constrain the amount of local correction where the signed
slider or the utterance would fold a triangle.

All morph production and the ambient neutral Smile calibration are in
Blender. No rest mesh, UV, rig, eye, blink, animation timing, or female
payload is changed here. The old male idle pulsed Smile to 0.1 although
the emotion and lip controls were zero; the idle Smile samples are now
zero. Live greeting, words and expression blends can still animate Smile
and the mouth.

```sh
node assets-src/pack-male-mouth-v19.mjs extract CORRECTED_MODELS /tmp/v19-mouth
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python assets-src/characters/male_mouth_v19.py -- \
  /tmp/v19-mouth RECONSTRUCTION_WORK/male-v19-landmarks.json
node assets-src/pack-male-mouth-v19.mjs inject CORRECTED_MODELS /tmp/v19-mouth OUT_MODELS
```

The Blender replay writes `male-mouth-keys-v19.blend` and an anatomical
audit. GLB packing changes only designated male shape accessors and the
ambient Smile samples; meshopt and all existing key names are kept.
