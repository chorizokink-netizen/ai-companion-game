# Mira and Marko for TalkingHead

Load `public/avatars/mira.glb` with `body: 'F'` and
`public/avatars/marko.glb` with `body: 'M'`. These are standalone
portrait-ready, full-body exports. No live site, native app, API, or
game avatar is replaced by this branch.

## Format and provenance

- [TalkingHead avatar requirements](https://github.com/met4citizen/TalkingHead/blob/e3facf9551020fa19fdbc9d6abb92f223498abb6/README.md#appendix-a-create-your-own-3d-avatar).
  The browser test uses that same commit's **index.html and engine**.
- Mira uses the exact v17 bob, game textures and fitted skin. Marko uses
  the clean MPFB2 head/base, groom, stubble and fitted sports outfit from
  [man-v20](https://github.com/chorizokink-netizen/ai-companion-game/tree/fa6e30ea190c10fb3ebfb45b14eace50724c0622f).
  The normal avatar models do not change.
- Blender bakes a T-bind, preserves the fitted joint locations and
  assigns Mixamo-compatible axes, teeth, tongue and eye articulation to
  `Armature`. The upstream `brunette-t.glb` serves only as an axis
  reference. No upstream geometry, textures, skin weights, or pose
  animation are packaged.
- The [MPFB workflow](https://github.com/met4citizen/TalkingHead/blob/e3facf9551020fa19fdbc9d6abb92f223498abb6/blender/MPFB/MPFB.md)
  points to the official CC0 **Faceunits 01** and **Visemes 02** packs.
  All 52 ARKit + 15 Oculus names are present on the face, teeth and
  tongue. Eyebrow targets correctly leave teeth still; `viseme_sil`
  is neutral. Matching ARKit ocular keys separately rotate the original
  eye surfaces around fitted pivots. A shape such as `tongueOut`
  moves the tongue mesh, not the surrounding skin.
- The Blender script authors and bakes all asset geometry, texture
  assignments, morphs and rigging. The Node tool only decodes/encodes
  interchanges and compresses the exported assets (Meshopt/WebP).
  No generative imagery or model assets are used.

## Portrait v2

The v17 bob keeps its original silhouette; a fitted opaque root underlayer and
short tapered strands close the opening above Mira’s forehead. Her original tee
extends to the waist and is refitted to the torso skin weights. Marko’s crew-neck
opening is smoothed along its welded edge and finished with skinned knit trim.
Both eyes have matching iris sizes, a subdued catchlight, and optical axes
calibrated for a front camera at approximately 0.9 m. The existing ARKit eye-look
keys move the entire textured surface. The project’s source-asset limit remains 1.8 MB per export.

## Portrait v3

Blender reshapes the fitted mouth targets rather than applying a browser-only
gain: **A** opens the jaw and exposes the upper teeth, **O** narrows the corners
and projects the rounded lips, and **M/P/B** closes the inner lip rims. The
remaining audible visemes retain their individual forms with smaller gains;
silence remains neutral. The exported-model check measures aperture, O
protrusion and corner contraction, and the M/P/B seal.

Marko's relaxed upper lids cover the top of the irises without changing the
blink closure. His tee clears the shoulder skin and follows the same local
weights under movement. Mira's bob uses a feathered root underlayer with
fractional vertex coverage; the masked fringe is tucked behind that transition. The close-up framing excludes the
hands, but the wider gesture shot still shows the working hand.

## Portrait v4

The original bob and crop remain intact behind the forehead. Their old
masked tips are recessed behind a thin, fitted alpha transition; Mira has
individually sculpted swept locks and both models have short tapered fibers
on the scalp. Marko's shorter edge uses a smaller mesh to preserve the
1.8 MB budget.

Both mouths retain the v3 motion and use twenty distinct crown shells,
individual warm enamel shades, darker gingival bands, and a darker matte
tongue. Mira's cheek blush, soft sub-cheekbone shading, and subtle pore
pattern are baked in Blender into the existing albedo UVs; the complementary
tangent normal also gives the pores relief in PBR viewers. The albedo detail
does not depend on a particular viewer's lighting or normal-map support.

## Reproduce

From the repository root, with the regular npm dependencies installed:

```sh
WORK=/tmp/talkinghead-avatar-source
mkdir -p "$WORK/input" "$WORK/out"
MPFB=f4f4f1ffa8203585730a7ce433b66738777ba168
TH=e3facf9551020fa19fdbc9d6abb92f223498abb6
V17=da95d1655c5725c2c3fd58fe67c3a2660286c4e2
V20=fa6e30ea190c10fb3ebfb45b14eace50724c0622f
REPO=https://raw.githubusercontent.com/chorizokink-netizen/ai-companion-game
curl -fsSL "https://raw.githubusercontent.com/makehumancommunity/mpfb2/$MPFB/src/mpfb/data/3dobjs/base.obj" -o "$WORK/input/base.obj"
for bundle in faceunits01 visemes02; do
  curl -fsSL "https://files2.makehumancommunity.org/functional/$bundle.zip" -o "$WORK/input/$bundle.zip"
done
curl -fsSL "https://raw.githubusercontent.com/met4citizen/TalkingHead/$TH/avatars/brunette-t.glb" -o "$WORK/input/brunette-t.glb"
curl -fsSL "$REPO/$V17/public/models/woman.glb" -o "$WORK/input/v17-woman.glb"
# Read the archived revision via Git: raw CDN may not expose stacked refs.
git cat-file -e "$V20^{commit}" 2>/dev/null || git fetch --depth 1 origin man-v20
for f in man.glb outfit-man-sport.glb; do
  git show "$V20:public/models/$f" > "$WORK/input/v20-$f"
done
node assets-src/talkinghead/transport.mjs prepare "$WORK/input/v17-woman.glb" "$WORK/woman.glb"
node assets-src/talkinghead/transport.mjs prepare public/models/outfit-woman-sport.glb "$WORK/woman-outfit.glb"
node assets-src/talkinghead/transport.mjs prepare "$WORK/input/v20-man.glb" "$WORK/man.glb"
node assets-src/talkinghead/transport.mjs prepare "$WORK/input/v20-outfit-man-sport.glb" "$WORK/man-outfit.glb"
node assets-src/talkinghead/transport.mjs prepare "$WORK/input/brunette-t.glb" "$WORK/ref.glb"
for cast in woman man; do
  blender -b --python-exit-code 1 --python assets-src/talkinghead/export_avatars.py -- "$WORK" "$cast" "$WORK/out"
done
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs "$WORK/input/brunette-t.glb"
```

With a pinned TalkingHead checkout at `$UPSTREAM`, prepare the private
offline voice fixture and run the actual test page:

```sh
npm install --prefix "$WORK/deps" three@0.186.0 dompurify@3.1.7 marked@14.1.3 d3@6.7.0
python scripts/talkinghead-fixture.py "$WORK/voice"
node scripts/talkinghead-review-server.mjs "$UPSTREAM" "$WORK/deps/node_modules" "$WORK/voice"
# In a second terminal:
node scripts/review-talkinghead-avatars.mjs
```

The test server changes only the upstream page's asset URLs and avatar
preset, serves dependencies locally, and keeps API calls out of testing.
An offline classical Flite fixture speaks **“Ah. No, Mom. Hello there.”**
The harness checks the engine’s English word mapping, then uses its public
`speakAudio` interface with timed visemes for the offline waveform and
verifies the live weights. Separate A/O/M review cards use equal, isolated
weights in the same engine, so adjacent phonemes don't obscure the comparison.
The same page checks blinks, gaze, smile and the built-in raised-hand
gesture. The portrait harness uses the engine’s frontal pose, measures pupil
aim against the lens, checks both eyes move together under the same gaze
command, and checks frontal head yaw on the smile frame. Only the screenshot
harness changes camera framing and controls the review poses.


## Portrait v5: orbit and game lighting

The approved v4 lips, dentition, bones and expression shapes are the input
to a second Blender-only finishing pass. Mira’s skinned lining closes the
crown under the existing bob. Her bob has continuous feathered coverage;
Marko keeps a depth-writing core at 0.5 and translucent terminal card rows.
Both neckline seams use the shirt's skinned boundary with the same weights
on both sides; no phone-camera or game lighting code is changed.

The GLB color atlas remains in the sRGB base-color slot. Skin roughness is
0.59/0.61, metallic and emission are zero, and linear normal maps use a
multiplier below 1. The game’s Lambert material drops the PBR normals and
roughness by design, so the restrained correction for the shipped warm light
is in the Blender-authored albedo, not a PBR effect that vanishes in game.
The existing low backing-resolution tier can still make any contour pixelated.

Run the v4 exporter above, or use the verified v4 GLBs at commit
`79827ab6520198812cbb4f71802a0dd4b3a6bf41`, then run:

```sh
for cast in mira marko; do
  node assets-src/talkinghead/transport.mjs prepare "$V4/$cast.glb" "$WORK/$cast-v4.glb"
  blender -b --python-exit-code 1 --python assets-src/talkinghead/portrait_v5.py -- "$WORK/$cast-v4.glb" "$WORK/out/$cast.raw.glb"
  node assets-src/talkinghead/transport.mjs pack "$WORK/out/$cast.raw.glb" "public/avatars/$cast.glb"
done
node scripts/check-talkinghead-avatars.mjs "$WORK/input/brunette-t.glb"
npm run build
# Start npm run dev -- --port 4175 in another terminal first.
REVIEW_RASTER=.72 REVIEW_ASSETS="$PWD/dist/avatars" node scripts/review-avatars-v5.mjs
```

The orbit harness opens the actual game's video call, freezes one live pose
per character, and aims the same camera at its head from 0°, −45°, +60° and
+32°/+20°. It neither changes the lights nor replaces the shader. The
committed frames use the production-compacted assets and the same .72
backing ratio the game sets at startup, pinned only for the stills. This is
not an FPS measurement. `REVIEW_DIAGNOSTIC=1` adds an exact +90° side,
rear, and below view for inspection outside the owner's swipe limits.
