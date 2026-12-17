# Spatial rooms for the handheld call

These rooms are derived from PR #70's project-authored Blender scenes, not
layered images. Mira keeps the planted window, kitchen cabinets, kettle,
shelves and pendant. Marko keeps the brick loggia, stitched beanbag, table, glass
mullions, built city and festoon. The geometry continues outside the original
portrait so the camera can drift, travel, pan to a prop or sit on a tabletop.
The web app still has the original day/evening stills as its loading and
download-failure backdrops.

The world uses metres, +Y up, +Z toward the viewer when the cast is facing the
camera. `src/call-handheld-room.js` records walkthrough/seat/table coordinates,
show-and-tell targets and original window/practical light locations. Furniture
meshes, including the phone-height console and the low seats, are included
in the room. Camera moves are not 2D transforms of a background layer.

## Rebuild

From the repository root, with Blender 4.3.2 and project Node dependencies:

```sh
WORK=/tmp/handheld-room-bakes
blender -b -t 3 --python-exit-code 1 -P assets-src/call-backgrounds/mira_kitchen.py -- "$WORK" --handheld
blender -b -t 3 --python-exit-code 1 -P assets-src/call-backgrounds/marko_loggia.py -- "$WORK" --handheld
node scripts/pack-handheld-rooms.mjs "$WORK" public/handheld-rooms
node --test src/call-handheld-room.test.js
```

The optional export leaves the original Cycles backdrop commands untouched. It
adds the traversable front of the room, bakes independent day and evening
vertex light in Cycles, then packs both light variants into the same indexed,
quantized mesh. Broad bounce light and averaging on shared material/normal
boundaries keep contact shadows soft in a low-poly vertex bake. Fine fixtures
and garden silhouettes are tessellated only as far as the mobile camera needs.
The city remains layered geometry with separate building faces and emissive
windows; the optically negligible glass sheet is removed to avoid overdraw.

Each room takes one draw when refreshing the cached, soft-focus room stage;
both portrait bands reuse that image. No runtime shadows or texture atlases.
Meshopt compresses geometry and both vertex-light variants. The room is loaded
only after the call's first draw and the renderer installs one light variant,
not both. Pages hashes and caches the selected asset on demand rather than
including it in the offline installation shell. The existing face key, color and exposure respond
to how near the actor is to the modeled window/practical source. No AI imagery,
stock textures, imported geometry or rights changes.
