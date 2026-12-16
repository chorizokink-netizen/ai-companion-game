# TalkingHead portrait v10

All model edits and the wrist/finger pose are authored in Blender 4.3. No new external assets or image generation. Accepted v9 supplies the starting GLBs; the scene uses the same TalkingHead renderer, lighting, avatar camera controls, and greeting timing.

- One adaptive subdivision pass spends 590 edge cuts on Mira and 710 on Marko. It rounds long angular transitions on the temple, cheeks and jaw while leaving the lip/eyelid rims and the collar alone. Weld-aware, corner-angle-weighted split normals keep the transition continuous across UV seams. All existing shape-key positions and rig weights are retained.
- The eye atlas carries subtle upper-lid occlusion; matched inner-canthus highlights are painted on the skin atlas, so both finishes read with the game’s diffuse renderer and leave eye rotation and blinking intact.
- Marko’s wrist and 15 finger axes are calibrated in Blender against the existing raised-hand template. The same game gesture now produces a camera-facing open palm, with distinct fingers. Joint centers, rest geometry, nail meshes, Mira’s rig and the game’s gesture code stay in place.

## Reproduce

From the repository root with npm dependencies installed, prepare the accepted v9 GLBs with `transport.mjs`, edit with Blender, then pack the authored GLBs. The v10 source limit is 2,000,000 bytes per avatar.

```sh
WORK=/tmp/talkinghead-v10
mkdir -p "$WORK/v9" "$WORK/input" "$WORK/output"
for cast in mira marko; do
  git show 6665330e29e50f6a512155c9fb4169b76ef1536b:public/avatars/$cast.glb > "$WORK/v9/$cast.glb"
  node assets-src/talkinghead/transport.mjs prepare "$WORK/v9/$cast.glb" "$WORK/input/$cast.glb"
  PYTHONDONTWRITEBYTECODE=1 blender -b --python-exit-code 1 \
    --python assets-src/talkinghead/portrait_v10.py -- "$WORK/input/$cast.glb" "$WORK/output/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/output/$cast.raw.glb" public/avatars/$cast.glb
done
node scripts/check-talkinghead-avatars.mjs
node --test src/*test*
npm run build
# Start npm run dev on port 4175 before capturing.
REVIEW_ASSETS=dist/avatars node scripts/review-avatars-v10.mjs
```

The eight game stills record neutral front, touch-orbited three-quarter, the real intro wave, and an isolated front close-up for each avatar. Each WebGL review draw backs a 390×844 mobile viewport at DPR 3 (1170×2532); the delivered 390×844 JPEGs are downsampled once. The capture-only translations keep the silhouette and hand in view. See [review.json](../../status/review/avatars-v10/review.json) for camera bounds, production GLB hashes, and the Marko palm check.
