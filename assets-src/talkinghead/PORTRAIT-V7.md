# TalkingHead portrait v7

Source: the accepted v6 avatar GLBs at `09c94147554f77c7f2ed99894cb6c307c922acd0`.
No external art or generative model was used. This pass retains the v6 groom,
stubble detail, articulation, Mixamo rig, ARKit and Oculus names. Blender authors
the new motion fields and updates the existing sRGB albedo only where needed.

- Joy raises both lip corners and cheek pads, with a Duchenne-like lower lid.
- Sadness raises the inner brows and lowers the lip corners; the game sets
  a modest downcast gaze.
- Surprise raises the brow arc, opens the lids and rounds the slightly open
  mouth; the jaw uses the existing articulated shape on the head and mouth.
- Thought lowers one brow, compresses the lip line and glances up to one side.

The adapter uses the existing game reaction names and doesn't change server
reaction logic, gesture selection, idle prompts or memory. Speaking temporarily
eases the expression baseline so A/O/M and other speech shapes remain legible.
The original lip sync, blink, eyes and geometry stay connected.

Mira’s smooth cheek masks reduce pink strength without flattening skin
luminance or pores. Marko’s diffuse feather fades from cheek color into the
existing individually drawn follicle pattern; the roughness and normal maps
remain as authored. Both corrections are in diffuse color, also seen in the
game’s Lambert path.

## Reproduce

From the repository root with its locked npm dependencies and Blender 4.x,
point `V6` to the verified two v6 GLBs:

```sh
WORK=/tmp/talkinghead-v7-rebuild
mkdir -p "$WORK" "$WORK/out"
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs prepare "$V6/$cast.glb" "$WORK/$cast.glb"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/portrait_v7.py -- "$WORK/$cast.glb" "$WORK/out/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs
node --test src/call-moods.test.js src/talking-head-models.test.js src/call-orbit.test.js shared/call-life.test.mjs
npm run build
# Start npm run dev -- --port 4175 separately.
REVIEW_ASSETS="$PWD/dist/avatars" node scripts/review-avatars-v7.mjs
```

The ten images use the actual in-game call at 390×844 CSS pixels, DPR 3,
and a 1170×2532 WebGL backing for one isolated still per pose. The files are
downsampled to 390×844 and do not imply a change to gameplay's adaptive
render resolution. The browser audit checks the active meshes and records
the actual eyes and jaw values. The front frames use neutral.
