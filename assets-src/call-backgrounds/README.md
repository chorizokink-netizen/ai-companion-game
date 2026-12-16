# Call rooms · Blender source

Both rooms use original Blender meshes, materials and art. No stock imagery, third-party textures, or generated imagery is used. Props are actual scene geometry and the cloudy/twilight window is modeled, not a pasted photo. Only the empty room is baked into each background so the live avatar remains independently animated.

- **Mira:** oak bookshelves, linen-shaded brass floor lamp, potted plant, and a loden armchair with a draped wool throw. The broad left daylight is replaced by the amber practical and rear-wall bounce at night.
- **Marko:** deep window reveal with visible dusk sky, an acoustic guitar with strings and rosette, three framed prints, and a walnut desk with a linen lamp, books and ceramic mug. Daylight enters screen right; the evening desk light and room bounce are screen left.
- Each Cycles camera sits on the portrait eye line (about 1.6 m) and focuses at the subject position in front of the room, with real lens depth of field. The broader Mira room lens frames the side furniture while keeping the same eye line; Marko uses a 17° vertical field of view. Blender's compositor reduces residual grain; the game does not blur the pictures again.

From the repository root with Blender 4.3 and Pillow:

```sh
WORK=/tmp/call-rooms
mkdir -p "$WORK/mira" "$WORK/marko"
blender -b --python-exit-code 1 --python assets-src/call-backgrounds/mira_room.py -- "$WORK/mira"
blender -b --python-exit-code 1 --python assets-src/call-backgrounds/marko_room.py -- "$WORK/marko"
python assets-src/call-backgrounds/encode_backgrounds.py "$WORK/mira" "$WORK/marko" public/backgrounds
```

The Blender scripts also save editable room scenes to the work folders. The WebP encoding step only resizes and compresses rendered pixels. See [the in-game review](../../status/review/backgrounds/README.md).
