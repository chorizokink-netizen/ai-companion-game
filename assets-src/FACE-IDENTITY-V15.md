# Five facial identities per avatar sex

V15 adds four individually sculpted, exclusive shape keys alongside the
unchanged neutral head. The four shapes differ independently in cheek/jaw
width, cheekbone depth, chin length, nose wings and projection, brow arch, orbital spacing and eye
aperture, lip fullness and mouth span. They are not reusable slider mixes.
The existing six sliders remain available as signed adjustments on top of
any selected identity. The skin, fitted outfits, face rig and speech/blink
targets do not change; relevant shapes also travel across eyes, brows, lashes,
teeth and the male beard.

- `face.identity`: integer 0–4; 0 is the shipped neutral and 1–4 select
  `Identity1`–`Identity4`. Identity changes don't remove the six sliders.
- The six appearance sliders retain the documented [v14 input ranges](FACE-CUSTOMIZATION-V14.md)
  but have stronger endpoint differences.
- `age`: 25–45 via `(years - 35) / 10`; positive age also activates eye
  wrinkles, tear trough and nasolabial relief. Negative age never inverts
  the wrinkles; it alters the smooth contour instead.
- `fullness`: independent, signed cheek/jaw volume, derived from the chosen
  body type without moving the lip line, ear roots or optical eye anchors.

### Rebuild

```sh
node assets-src/pack-life-v12.mjs extract public/models /tmp/v15-face
blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/face_identity_v15.py -- /tmp/v15-face
node assets-src/pack-face-identity-v15.mjs /tmp/v15-face public/models/customization-v15.glb
```

The optional glTF carrier holds unique exact fitted-space lookup points. Eye shifts carry the orbit and lash field together, without changing the existing gaze rig. New
morph displacements use normalized 16-bit channels, while body and beard
normal deltas use 8-bit channels; none of the base geometry, lip-sync
delta arrays, or v13 expression animation data is re-encoded. The combined
carrier is 228,264 bytes. It is not needed to load an unchanged neutral
avatar. Tested with the five fitted wardrobes on each base rig, including
signed controls and simultaneous facial expressions.
