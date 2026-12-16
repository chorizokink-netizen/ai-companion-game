# v21 mobile cat source

The geometry, rig, weights, organic topology, eyes, whiskers, and coat
patterns are original Blender work released with the project assets
under CC0-1.0. No external model, image, captured texture, or generative
asset is used. See also `LICENSES.md` for the project's other assets.

Rebuild the source entirely in Blender:

```bash
blender -b --factory-startup --threads 4 --python-exit-code 1 \
  --python assets-src/build-cat-v21.py -- "$OUT"
blender -b "$OUT/cat-rig-v21.blend" --threads 4 --python-exit-code 1 \
  --python assets-src/cat-motion-v21.py -- "$OUT"
```

The bind file has **2,722 triangles total** before the optional ball and
binds both skin/face meshes to the same `Cat_Armature`. Origin is centered
at floor contact; Blender −Y/Z-up becomes glTF +Z/Y-up. Main body was
joined, remeshed, relaxed and decimated in Blender; painted detail stays
spatially consistent across the unwrapped triangle atlas. Body and all
facial features deform with the rig. The portrait-critical features are
actual low-poly surfaces, not floating textures.

The rigged Blender stage packs a single 768×256 diffuse image
`CatCoatStrip_V21` on `Cat_Fur_V21`. Ginger, silver-grey tabby and tuxedo
coat colors share the same UVs/silhouette. Runtime selects texture offset
X 0, 1/3 or 2/3 using a cloned map; geometry and asset download are
identical for all three variants. Texture baking is deterministic
coordinate-based Blender authoring; the packed PNG is a source image,
with WebP used for runtime transport.
