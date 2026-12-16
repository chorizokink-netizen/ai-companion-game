# TalkingHead portrait v8

The v8 pass reads the accepted v7 source GLBs at
`6426cc6aaf0519e4f0b2a31bffd6fd5de77bc8f4`. No new generated art or external
geometry is used.

- **Mira’s bob:** signed rays from the front showed several partly
  transparent cards coinciding with the cheek. Fractional coverage is
  reduced by one smooth 3D envelope across the participating original and
  layered cards to avoid the visible edges of stacked rectangles. The
  accepted silhouette, layer geometry and pigment stay in place.
- **Dental arches:** reshape the existing central incisal edges subtly,
  assign each healed crown and gingival band to a rigid arch in jaw-open
  (no stretching tips), and seat the two arches separately for surprise.
  The upper row shows from behind the lip, with less lower enamel visible.
  The same surprise control rounds the mouth without replacing v7’s
  surprised brows/eyes. All 15 Oculus viseme delta fields are retained.
- **Shots:** the real in-game call captures the five expressions/poses at a
  390×844 CSS viewport and DPR 3. Before each still, the harness evaluates
  the skinned head and hair silhouette, translates only that still’s
  camera to center both sides, renders at 1170×2532, and writes 390×844.
  Neither the in-game camera nor adaptive rendering is changed by v8.

## Reproduce

From the repository root with its locked npm dependencies and Blender 4.x,
point `V7` to the verified two v7 GLBs:

```sh
WORK=/tmp/talkinghead-v8-rebuild
mkdir -p "$WORK" "$WORK/out"
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs prepare "$V7/$cast.glb" "$WORK/$cast.glb"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/portrait_v8.py -- "$WORK/$cast.glb" "$WORK/out/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs
node --test src/call-moods.test.js src/talking-head-models.test.js src/call-orbit.test.js shared/call-life.test.mjs
npm run build
# Start npm run dev -- --port 4175 separately.
REVIEW_ASSETS="$PWD/dist/avatars" node scripts/review-avatars-v8.mjs
```

The game review checks that each photographed head keeps a clear silhouette
margin and verifies the surprise dental target on the loaded tooth mesh.
