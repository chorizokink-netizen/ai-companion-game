# Companion asset pack
The runtime files are in `public/models`; `manifest.json` is the integration contract. The game source is not part of this pack. Character and outfit GLBs are metre-scale, Y-up, and face local +Z in the exported coordinate frame. Hair and clothing IDs are the same for both avatars; the meshes are individually fitted.

## Loading and swapping in Three.js
- Resolve paths relative to the manifest. Set `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)` before loading any GLB. Load only one avatar and the currently needed wardrobe pieces. Dispose of unused geometry/textures when appropriate.
- The avatar comes dressed. Use its own mixer at the avatar GLTF scene root, `LoopRepeat`, and the exact clip names in the manifest. Moving activities are authored as in-place cycles. Use the room's authored anchors for position and yaw.
- The haircut packs contain four skinned meshes with identical bind rigs. Do not mount the whole pack. Select the haircut by name; clone only that object and bind with the avatar’s joint objects in the incoming mesh’s joint-name order and its authored inverse-bind matrices. Keep its bind matrix. Then replace only the old hair.
- An outfit GLB contains the matching garment and a fitted skin replacement. Bind the garment as for hair. A multi-material garment can be a group: traverse its children and rebind every skinned primitive. Copy the replacement skin’s geometry onto the avatar body (do not rename or replace the avatar body object that owns its facial animation tracks). The body uses the original skin material; keep it, call `updateMorphTargets()`, and restore the active facial weights by name. Remove the previously active outfit. The fitted skin omits only covered faces; don’t layer the original and the replacement at once.
- Clone materials locally before changing colour. The named slots in the manifest preserve normal maps, fabric detail and hair transparency. The skin is textured; set a tint rather than replacing the albedo.
- For the static room use `room-lightmap.png` with Three.js `TextureLoader`, `channel=1`, `flipY=false`, and `SRGBColorSpace`. Assign to the static materials on written-out UV1; do not replace their PBR base materials. Use separate lighting for the animated characters.

## Blender sources
- The room source is `build-room.py`; see `ROOM.md`.
- `characters/` contains the body build script, source lock and review generator. Build inputs are listed in `LICENSES.md`. `fit_cc0.py` combines the official CC0 asset-pack ZIP with `characters/mh08-fitted.json` indexed coordinates, and calls `build_wardrobe.py` for the authored sport outfit. It packs downscaled maps into a Blender file. See the script usage below.
- `animate_companion.py` contains the Blender-authored skeletal and face choreography. `export_avatars.py` installs the clips, then exports geometry and renders proofs. The editable avatar base and room recipes contain no rendered AI assets.
- Example: `blender -b assets-src/characters/humanoid.blend --python assets-src/fit_cc0.py -- path/to/makehuman_system_assets_cc0.zip assets-src/characters/mh08-fitted.json path/to/wardrobe.blend`, then `blender -b path/to/wardrobe.blend --python assets-src/export_avatars.py -- path/to/raw path/to/review`. Compress each emitted GLB with `node assets-src/meshopt.mjs INPUT.glb OUTPUT.glb` after installing the pinned tooling from `assets-src/package.json`. This step only encodes the Blender-authored geometry.

Rebuild the manifest with `python3 assets-src/build_manifest.py`, validate with `node assets-src/inspect-glbs.mjs public/models/*.glb`, and exercise the Three.js loader and shared bind rig with `node assets-src/smoke-three.mjs public/models`.

For the game-side integration, version the manifest URL and dependent asset requests across releases so a service worker cannot mix an older manifest with newer GLBs. Keep the existing procedural fallback when offline or on an unsupported runtime. No game code was changed by this asset branch.

## v6 character rebuild

Run this subsection from the original `hair-v6` branch.

The [face pipeline](characters/FACE-V6.md) starts from the original rigged
avatar and fitted-skin GLBs, using MakeHuman age targets and a Blender sculpt.
Its output is the input model directory in the following commands. Copy
`public/models/manifest.json` from the original model set into that intermediate
directory. Non-avatar assets referenced by that manifest are not regenerated.

From the repo root, using Blender 4.3 and Node.js 24:

```sh
npm install --prefix assets-src
blender -b assets-src/characters/humanoid.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/groom_hair_v6.py -- /tmp/grooms
blender -b /tmp/grooms/strand-grooms-v6.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/review_grooms_v6.py -- /tmp/views
node assets-src/pack-hair-v6.mjs /tmp/face-built /tmp/grooms /tmp/packed-v6
```

The generated Blender scene retains all source `Curves` and their card meshes.
The model exports use three layers of staggered tapered strand groups per
hairstyle, with a shared baked alpha, normal, and per-lock tint. The mobile
pack embeds all four styles beneath the existing head joint so switching does
not fetch a hair pack. Only the chosen style enters the live scene; the legacy
separate MakeHuman hair packs remain unchanged. The fitted outfit model
supplies geometry only for exposed skin, so its duplicate skin texture is not
transferred. The source rig, pose clips, scene, and room GLBs stay unchanged.

## v7 groom update

Run this subsection from the original `hair-v7` branch.

Use the verified model set and v6 instructions on branch `hair-v6` for the
original v6 groom. For v7, rebuild only the hair over the verified v6 GLBs:

```sh
blender -b assets-src/characters/humanoid.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/groom_hair_v7.py -- /tmp/grooms-v7
blender -b /tmp/grooms-v7/strand-grooms-v7.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/review_grooms_v7.py -- /tmp/views-v7
node assets-src/pack-hair-v7.mjs /path/to/v6/public/models /tmp/grooms-v7 /tmp/packed-v7
```

The new Blender groom uses staggered, short root cards on the crown rather
than an opaque scalp. Its atlas contains neutral value detail and opacity,
not hair pigment. The renderer takes pigment directly from the color slot.
The packing pass enforces each original v6 character GLB's byte ceiling and
does not touch outfits, the room, or the prop model.

## v8: jaw-length bob and fitted facial poses

Use the original `hair-v7` branch to reproduce the v7-specific groom. In v8,
the Blender cards add a staggered root layer over the crown and temple seams;
the bob is draped against a level jaw-length trim plane rather than left with
long feather cards below the hem. All eight styles keep the v7 pigment slots.

```sh
blender -b assets-src/characters/humanoid.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/groom_hair_v8.py -- /tmp/grooms-v8
blender -b /tmp/grooms-v8/strand-grooms-v8.blend --factory-startup \
  --python-exit-code 1 --python assets-src/characters/review_grooms_v8.py -- /tmp/views-v8
node assets-src/characters/face-v8-io.mjs extract /path/to/v7/public/models /tmp/face-accessors-v8
blender -b -t 4 --factory-startup --python-exit-code 1 \
  --python assets-src/characters/face_v8.py -- /tmp/face-accessors-v8
node assets-src/characters/face-v8-io.mjs inject /path/to/v7/public/models /tmp/face-accessors-v8 /tmp/face-v8-models
node assets-src/pack-hair-v8.mjs /path/to/v7/public/models /tmp/grooms-v8 /tmp/packed-v8 /tmp/face-v8-models
```

The optional last directory contains the outputs of the v8 Blender face
pipeline. The mobile pack validates each actor/outfit/room combination
against the exact v7 byte totals before accepting it.
