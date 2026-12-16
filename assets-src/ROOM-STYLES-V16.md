# Room styles v16

All three palettes, texture tiles and botanical shelf objects were authored
directly in Blender. They are original CC0 assets. They keep the room's UV0
layout, baked irradiance (UV1), camera anchors, furniture geometry and activity
colliders. The unselected/default room uses none of the style files. One
selected file supplies all of that theme's 20 named material entries:

| Palette | Key materials |
| --- | --- |
| Scandinavian | Chalk limewash, bleached birch, oatmeal linen, sage |
| Dark modern | Graphite stonewash, smoked ash, slate upholstery, nickel |
| Plant-cozy | Sage limewash, honey oak, moss upholstery, clay, shelf greenery |

`StyleSwatches` represents material data and is never placed in the room.
`StylePlantDecor` is an optional additional node in the plant theme only;
it runs along the rear kitchen shelving, outside every avatar's reach/path.
The existing five independently selectable décor items do not depend on it.
Each texture is 112 px or smaller; the model files carry no room mesh duplicate.

```sh
blender -b -t 3 --python assets-src/build-room-styles-v16.py -- /tmp/styles-v16
mkdir -p public/models/styles
for style in scandinavian modern plants; do
  node assets-src/meshopt.mjs "/tmp/styles-v16/$style.glb" "public/models/styles/$style.glb"
done
node --test src/room-style-materials.test.js
```
