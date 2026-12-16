# v20: direct MPFB2 male face graft

The face is the verified, unsculpted MPFB2 v2.0.15 `base.obj` at commit
`f4f4f1ffa8203585730a7ce433b66738777ba168`, under
[CC0-1.0](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/LICENSE.ASSETS.md).
[OBJ](https://github.com/makehumancommunity/mpfb2/blob/f4f4f1ffa8203585730a7ce433b66738777ba168/src/mpfb/data/3dobjs/base.obj):
SHA-256 `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`.
This is the same raw mesh and eye-height registration used by the v19
control. It is not the previously sculpted game neutral and no macro,
target, head archetype, or smoothing modifier is used on its neutral form.

The only donor-space registration is native decimeters to meters (×0.1)
and +0.9074833516693115 m Y in glTF coordinates. Blender samples the
original mesh at the matching surface UVs. In the center the stock
registration is exact; it tapers only where joined to the original neck,
upper scalp, and farther sides of the head. Original mouth-rim polygon
curves are sampled directly in the small area where the runtime
decimation misses the outer lip rim (this would otherwise open a jagged
slit). The stock smooth unit normal field is transferred separately.
Eye, lash, brow, and mouth internals are aligned in the companion stock
attachment pass. The original beard shell is reprojected in Blender
while preserving its signed clearance, material, and UV atlas.

## Reproduce the facial surface layer

Run from the repository root with the approved v19 model directory and
the above CC0 OBJ. This is the stage before the v20 attachments, official
expression/viseme morphs, and new stock-compatible custom slider assets:

```bash
node assets-src/rebase-male-head-v18.mjs extract "$V19_MODELS" "$WORK"
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 blender -b --factory-startup \
  --threads 2 --python-exit-code 1 \
  --python assets-src/characters/graft_mpfb2_v20.py -- "$WORK" "$MPFB2_OBJ"
node assets-src/rebase-male-head-v18.mjs inject "$V19_MODELS" "$WORK" "$OUT"
```

The Blender step also writes `mpfb2-face-map.npz`:
`body_ids/body_weights` identify 3 or fewer source vertices and their
weights, `beard_ids/beard_weights` use up to 9, `body_gain/beard_gain`
control feathered falloff, and `old_body/new_body/old_beard/new_beard` are
matching runtime coordinate rows. Multiplying an official target by the
weights and gains and converting source units by ×0.1 transfers its delta.

The numeric provenance audit found 1,424 fully weighted rows matching the
direct source sample within floating-point precision. This stage leaves
topology, joint rig, skin weights, UVs, textures, material, grooms,
wardrobe geometry, and female assets untouched.
