# Blender face customization v14

Six signed appearance keys start from the released neutral face. They use the
same fitted skin/lash/brow/teeth/beard coordinates as v13; hair, existing
expression clips, base avatars and outfits remain unchanged. The carrier is
an optional set of vertex positions and normal deltas, not another renderer
mesh. Face shape coordinates stay exact for sparse matching across all ten
fitted skins; Blender quantizes only delta vectors below the portrait pixel
threshold. The v14 carrier is 198,100 bytes with meshopt compression.

| Input | −1 | +1 |
| --- | --- | --- |
| `eyeShape` | longer almond | rounder aperture |
| `nose` | narrow, less projection | broader, more projection |
| `lips` | thinner vermilion | fuller vermilion |
| `jaw` | tapered | squarer chin and jaw |
| `brows` | flatter | higher arch |
| `age` | 25 | 45 |

Age in years is `35 + 10 * age`. The neutral position is zero for all fields.
Positive face values and opposite signed values use the same relative
Blender shapes. A preset is simply saved values for these six inputs.
Emotion and appearance layers live on the same actor; install or dispose them
in either order without overwriting the original speech/blink weights.

From the repo root, after installing the asset dependencies:

```sh
node assets-src/pack-life-v12.mjs extract public/models /tmp/v14-face
blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_customization_v14.py -- /tmp/v14-face
node assets-src/pack-face-customization-v14.mjs /tmp/v14-face public/models/customization-v14.glb
```
