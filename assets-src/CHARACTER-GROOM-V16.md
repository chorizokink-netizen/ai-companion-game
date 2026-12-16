# v16 dry women’s grooms and fine stubble

Reviewed the v8 tied style, the v13 soft-hairline portrait and the v15
customization portraits before re-baking. All four women's hairstyles keep
the same silhouette family, name, styling option, dye slot and soft forehead
edge. The tied hairstyle has broader overlapping undercards and more volume
through the tail, without an opaque cap or extra triangles. The Blender
atlas has lower filament contrast and shallower normals for a dry finish.

The male stubble reuses the fitted skinned `Male_Beard_V6` surface and
`Beard_V6` material. Its alpha is a Blender bake of small stratified fibers,
with smooth thinning through the cheek, upper lip, sideburn and neckline.
The existing facial morph and speech bindings continue to deform its
unchanged vertices. The UI can hide the surface without modifying the skin,
or show it using its baked alpha without a heavy painted underlay.

### Rebuild

```sh
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
  --python assets-src/characters/groom_hair_v8.py -- /tmp/v16-groom --dry-female-v16
node assets-src/pack-hair-v8.mjs public/models /tmp/v16-groom /tmp/v16-hairpacked --dry-female-v16
node assets-src/pack-stubble-v16.mjs extract public/models/man.glb /tmp/v16-stubble
blender -b --factory-startup --python-exit-code 1 \
  --python assets-src/characters/stubble_v16.py -- /tmp/v16-stubble
node assets-src/pack-stubble-v16.mjs inject public/models/man.glb /tmp/v16-stubble /tmp/v16-stubble/man.glb
```

Overlay the two model outputs and refresh their manifest bytes and SHA-256.
Neither v16 output increases the asset byte budget. All underlying geometry
and groom/texture authoring is in Blender; JavaScript transfers the assets to
compact WebP and meshopt glTF.
