# Male crop v18

The male default crop is a true Blender groom. Three staggered rows make
a scalp-hugging interleaved lining, while independently combed short locks
bend up off the crown. Each lock has a center ridge and uneven tapered ends,
and a separate set of fine hairline wisps breaks up the edge. All guide curves
are kept in the rebuilt `.blend`; only the 3,488 ribbon triangles and small
packed alpha/normal textures are shipped. No opaque shell is used.

The default crop is still `Hair_M_Crop`, mounted on the existing
`Head/Hair_V9_RestSpace`. Its Blender-baked `Hair_V18_Crop_Pigment`
is achromatic and accepts the selected dye through the existing renderer.
The three alternate styles, female avatar, wardrobe, stubble and facial
deformation are not modified by the rebuild. Production still splits the
three non-default male hairstyles into opt-in payloads.

```sh
blender -b assets-src/characters/humanoid.blend --factory-startup -t 3 \
  --python-exit-code 1 --python assets-src/characters/crop_groom_v18.py -- /tmp/v18-crop
node assets-src/pack-crop-v18.mjs INPUT_MAN.glb /tmp/v18-crop/crop.glb OUTPUT_MAN.glb
```

Update the male asset size and digest, crop triangle count, and crop material
slot in the model manifest after integrating the outputs. The source geometry
and bake are Blender-only. The Node script changes GLB packaging, WebP
transport and meshopt compression, without editing the shape or UVs.
