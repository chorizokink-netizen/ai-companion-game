# v23: curled cat sleep

This release replaces only the sleeping clip in the v22 cat GLB. The same
one-tail bind geometry, materials and coat atlas are reused. All 262
non-sleep animation channels and 65 base/morph geometry accessors are
byte-compared on the decoded GLBs, as are the original textures.

The relaxed curling pose is keyed in Blender. Pelvis, spine, chest, neck
and head follow a nearly circular planar path without cumulative roll,
the rear knee poles point inward/down, the forepaws support the chin,
and the lowered tail wraps around to the nose. Lids stay shut. Two small
breath cycles over the 5.4s loop move the torso by no more than a few
millimetres.

## Replay

```sh
WORK=/tmp/cat-v23
mkdir -p "$WORK"
# CAT_BLEND is the rebuilt one-tail cat-rig-v22.blend (CAT-V22.md).
blender -b "$CAT_BLEND" -t 4 --python-exit-code 1 \
 --python assets-src/cat-sleep-v23.py -- "$WORK/sleep"
blender -b "$WORK/sleep/cat-sleep-v23.blend" -t 3 --python-exit-code 1 \
 --python assets-src/cat-contact-v23.py -- "$WORK/sleep-contact.json"
node assets-src/pack-cat-sleep-v23.mjs "$V22_CAT_GLB" \
 "$WORK/sleep/cat-sleep-v23-source.glb" "$WORK/cat-v23.glb"
node scripts/check-cat-sleep-packed-v23.mjs "$WORK/cat-v23.glb" \
 "$WORK/sleep/cat-sleep-v23-ik.json"
```

The Blender check projects 1.6 mm support rays onto actual skinned chin
and forepaws, samples the true top-view outline, and records the distance
between nose and tail. The v23 pose has a 0.345 × 0.339 m top outline,
244–262 sampled chin/forepaw contact rays, less than 3.5 mm maximum skin
compression at that soft contact, and roughly 6.7 mm nose-to-tail clearance.
The runtime loads only the combined GLB. Export retains constant non-bind
bone poses explicitly; the packed-pose check compares 1,956 joint frames
to Blender with a worst error of 0.026 mm.
