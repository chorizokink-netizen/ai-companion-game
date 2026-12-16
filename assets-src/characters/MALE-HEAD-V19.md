# Male rest anatomy v19

The baseline for this pass is the shipped MakeHuman/MH08-derived v18 male,
not the generic unregistered donor. The upstream mesh and sculpt targets
remain locked in `makehuman-v18/source-lock.json`. Their CC0 provenance
and license are documented in `MALE-HEAD-V18.md` and `../LICENSES.md`.
No external texture or mesh is added by this rest-pose correction.

## Replay the geometry layer

From the repository root, with the original v18 model directory and the
same verified MakeHuman `base.obj` used for v18:

```bash
node assets-src/rebase-male-head-v18.mjs extract "$V18_MODELS" "$WORK"
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 blender -b --factory-startup \
  --threads 2 --python-exit-code 1 \
  --python assets-src/characters/rest_male_face_v19.py -- "$WORK" "$MH_BASE_OBJ"
node assets-src/rebase-male-head-v18.mjs inject "$V18_MODELS" "$WORK" "$OUT"
```

This is the neutral-geometry layer, before any v19 pigment or deforming
mouth-channel packs. It uses symmetric **mutual** 3D correspondences on
welded oral vertices and distinguishes the wet upper/lower surfaces using
the existing jaw morph, not only height or projected position. The central
slit is approximately 0.24 mm tall in projection at neutral; the rows
remain separated in depth. The lower oral roll is relaxed without
flattening the actual edge. The nasal correction treats the tip dome,
columella, bridge and alae separately and fades before the orbital region.
The diagnostic `$WORK/male-v19-landmarks.json` reports the fit and exact
exterior UV landmarks for independent pigment and morph authoring.

The Blender layer uses the same glTF weld map for the five fitted head
skins and the existing beard cage, and reorients normals. It does not
change any position morph deltas, rigs, skinning, neck, scalp, grooms,
wardrobe geometry, UVs, animation sampler data, or any of the female
streams. Geometry audit: 148 oral mirror matches, 596 changed triangles
(over an 0.08 mm change threshold), none reversed, minimum updated/original
area ratio 0.48. All eight reassembled GLBs pass Khronos validation.
