# Call rooms · Blender source

Both rooms use original Blender meshes, materials and art. No stock imagery, third-party textures, or generated imagery is used. Props are modeled, including the Marko window and its blue-hour exterior. Only the empty room is baked into the backdrop; the live avatar is rendered separately at the focus plane.

- **Mira:** oak bookshelves, linen-shaded brass floor lamp, potted plant, and loden armchair with a draped wool throw. The broad slate-blue daylight is replaced by the amber practical and rear-wall bounce at night.
- **Marko:** deep window reveal with visible dusk sky, an acoustic guitar with strings and rosette, three framed prints, and a walnut desk with a linen lamp, books and ceramic mug. Daylight enters screen right. In v3 evening the dark navy exterior is camera-visible only; the diffused desk bulb is the sole source of interior light, including Cycles bounce.
- Both Cycles cameras are fixed at **f/1.8**, with a face-plane focus and unchanged framing. Mira’s v3 virtual lens and portrait gate are scaled together to maintain the field of view while increasing the physical entrance pupil (156 mm / 124.8 mm gate, 2.42 m focus). Marko retains his 52.195 mm / 15.6 mm portrait gate and approximately 1.96 m focus. This keeps the backgrounds deeply defocused without changing the shipped portrait camera. Blender’s native compositor and sparse firefly cleanup control residual sampling noise.

From the repository root with Blender 4.3 and Pillow:

```sh
WORK=/tmp/call-rooms
mkdir -p "$WORK/mira" "$WORK/marko"
blender -b --python-exit-code 1 --python assets-src/call-backgrounds/mira_room.py -- "$WORK/mira"
for name in mira-day mira-evening mira-day@3x mira-evening@3x; do
  blender -b --python-exit-code 1 --python assets-src/call-backgrounds/finish_mira_room.py -- \
    "$WORK/mira/$name.png" "$WORK/mira/$name-finished.png"
done
blender -b --python-exit-code 1 --python assets-src/call-backgrounds/marko_room.py -- "$WORK/marko"
blender -b --python-exit-code 1 --python assets-src/call-backgrounds/finish_mira_room.py -- \
  "$WORK/marko/marko-dusk.png" "$WORK/marko/marko-dusk-finished.png"
python assets-src/call-backgrounds/encode_backgrounds.py "$WORK/mira" "$WORK/marko" public/backgrounds
```

The Blender scripts also save editable room scenes to the work folders. The WebP encoding step only sizes and compresses Cycles pixels. Revised files use `-v3` paths in addition to the build’s content revision, and the accepted Marko day keeps its original path and bytes. See [the in-game review](../../status/review/backgrounds/README.md).

## Optional call rooms

`mira_kitchen.py` models Mira’s kitchen, with a planted window, ceramic kettle,
cup shelves and a warm table pendant. `marko_loggia.py` models Marko’s enclosed
loggia, with a squash-shaped beanbag, festoon lights, glazing and modeled city
silhouettes and windows. Both use project-authored Blender geometry and materials
with no imported pictures, third-party textures, or generated imagery.

Each camera matches the existing call backdrop for that companion, with a
face-plane focus and f/1.8 aperture. Daylight and evening light are separate
Cycles renders. The in-game portrait direction, fill, rim and exposure are in
`public/backgrounds/lighting.json`.

```sh
WORK=/tmp/rooms-2
mkdir -p "$WORK"
blender -b -t 4 --python-exit-code 1 -P assets-src/call-backgrounds/mira_kitchen.py -- "$WORK"
blender -b -t 4 --python-exit-code 1 -P assets-src/call-backgrounds/marko_loggia.py -- "$WORK"
python assets-src/call-backgrounds/encode_rooms2.py "$WORK" public/backgrounds
```

The room picker preserves the current call and saves the room independently
per companion. It keeps the old backdrop and portrait lighting until the selected
image decodes. Only the active size and room are fetched. The optional rooms each
have one default-outfit/default-hairstyle startup poster per lighting variant; any
other wardrobe selection uses the existing inline fallback, not an incorrect poster.
