# TalkingHead portrait v6

The Blender pass starts with the accepted v5 source GLBs, published at
`5e702b2e2649b55e4f0cd82b6fb7f0dc4df4df00`. It keeps the original bone
axes, face UVs, collar fitting, accepted A/O/M movement and the 52 ARKit /
15 Oculus controls.

- **Mira:** reform the v5 bob locally, overlapping 14 thin, tapered locks
  with irregular hem fibres and a few ear-side whiskers on one head-skinned
  mesh. The fitted scalp and soft cheek-side coverage remain in place.
- **Marko:** replace the translucent, broad beard layer with hand-authored
  UV-space pigmentation for discrete follicles and subtle pores. In-game
  Lambert uses that RGB texture directly. The PBR skin is roughness 0.635
  with the existing subdued normal scale and no emission/metal. The rest
  face and attachments have a coordinated 0.4–1.2 mm asymmetry without
  changing existing viseme deltas.
- **Both:** four new local morph channels (brow knit, brow lift, half-smile,
  squint) use the fitted original ARKit target fields, plus soft medial brow
  sculpting. The call adapter maps the four expression channels into the
  real TalkingHead neutral/happy/sad mood templates and registers a measured
  surprised baseline. The stock blink, eye contact and lipsync remain active.

## Reproduce

From the repository root with its locked npm dependencies and Blender 4.x,
point `V5` to a directory with the two verified v5 GLBs:

```sh
WORK=/tmp/talkinghead-v6-rebuild
mkdir -p "$WORK" "$WORK/out"
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs prepare "$V5/$cast.glb" "$WORK/$cast.glb"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/portrait_v6.py -- "$WORK/$cast.glb" "$WORK/out/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs
node --test src/call-moods.test.js src/talking-head-models.test.js src/call-orbit.test.js
npm run build
# Start npm run dev -- --port 4175 in another terminal first.
REVIEW_ASSETS="$PWD/dist/avatars" node scripts/review-avatars-v6.mjs
```

The 12 review frames are the actual call running at CSS viewport 390×844
with devicePixelRatio 3 and a 1170×2532 WebGL backing for each isolated
still, then downsampled to 390×844. The diagnostic profile uses the real
+60° swipe with a slight still-only reframe to keep the back of the bob
visible. These stills do not change production adaptive resolution or
measure physical iPhone rendering speed. The review JSON records TalkingHead
mood names, active mesh influences, and the compacted GLB fingerprints.
