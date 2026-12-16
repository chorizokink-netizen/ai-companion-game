# TalkingHead portrait v9

The starting point is the accepted v8 GLBs at
`8c126c46443955e542a23a22365f7619abc6fa5b`. All geometry and surfaces in
this pass are authored in Blender. It retains the v8 surprise tooth
seating, four moods, and the original bone axes, ARKit and Oculus names.

- **Mira’s cheeks:** two fitted inner locks write depth and cover the
  light show-through at the inner margin. Their edge fibres have a separate
  sub-millimeter fade. The previously approved outer bob, strands and scalp
  remain unchanged, rather than broadening their alpha again.
- **Mira’s lips:** mute the inner vermilion/liner revealed by a surprised
  mouth and bring the tongue into the same natural rose-brown family;
  no new cosmetic color is applied to an idle expression. Teeth and
  expression geometry are unchanged by this edit.
- **Both hands:** rescale the palm and fingers around the stationary wrist,
  moving the original finger pivots with the geometry while keeping their
  axes. Add palm volume, modest natural crease and webbing shading to the
  existing sRGB atlas, and ten curved unpolished nail plates with separate
  distal phalanx skin weights. Both hand rigs and their wave are the
  existing ones; no gameplay, gesture, camera, or light settings change.

## Reproduce

From the repository root with its locked npm dependencies and Blender 4.x,
point `V8` to the verified two v8 GLBs:

```sh
WORK=/tmp/talkinghead-v9-rebuild
mkdir -p "$WORK" "$WORK/out"
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs prepare "$V8/$cast.glb" "$WORK/$cast.glb"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/portrait_v9.py -- "$WORK/$cast.glb" "$WORK/out/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs
node --test src/call-moods.test.js src/talking-head-models.test.js src/call-orbit.test.js shared/call-life.test.mjs
npm run build
# Start npm run dev -- --port 4175 separately.
REVIEW_ASSETS="$PWD/dist/avatars" node scripts/review-avatars-v9.mjs
```

The reviewed stills are from the game's call, not a Blender render or a
separate viewer. They use 390×844 CSS, DPR 3 and a 1170×2532 WebGL backing
for each still, then are resized to 390×844. Three-quarter uses the actual
touch orbit, and wave comes from the actual greeting (the same pose family
as `status/review/call-life-2/01-wave.png`). Close-up review framing alone
keeps the full head and waving hand visible.
