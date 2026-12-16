# Male donor head, v18

This is a body-compatible replacement facial surface, built from original
[MakeHuman mh08](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data)
CC0 anatomy, not another runtime smoothing filter. The pinned MakeHuman
rectangular-head, adult mandibular/chin, malar, buccal, vermilion, nasal and
ear relief targets were combined on the original male donor vertices in
Blender. The donor replaces the facial planes using the shipped object's
existing UV chart as barycentric correspondence. A transition preserves the
unchanged scalp/crown, lower collar and eye/lash landmarks. Local triangle
orientation checks cover the neutral seam and every original signed control,
identity and expression independently.

- Original existing armature, skin binds, UVs and index topology remain
  unchanged. Existing facial position morph/animation deltas are not altered.
  Blender normals are reconstructed and authored normal deltas are reoriented
  only where the new planes require it.
- The fitted skin applied beneath each of the five outfits is reconstructed
  from the same donor, so switching clothes does not change the face.
- The original beard carrier is conformed to the new anatomy with its same UVs
  and signed distance to the underlying surface preserved.
- Female meshes and shared carrier streams, the palette and texture slots,
  hair, teeth and the animated eyes/lashes are preserved by the geometry tool.

The [asset license](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.ASSETS.md)
is **CC0 1.0 Universal**. Each bundled original target in
`makehuman-v18/` is listed by exact upstream path and SHA-256 in
`makehuman-v18/source-lock.json`. The common base OBJ also has a pinned
SHA-256 and is fetched from the official MakeHuman release tree, not
redistributed again. No MakeHuman runtime code, image generation, or
third-party textured scan is used.

Run against approved **faces-v17** models, not already reconstructed v18 models:

```sh
REV=a8bc2d54ff0ac92e78ff71431b1023eda42bf482
curl -fL "https://raw.githubusercontent.com/makehumancommunity/makehuman/$REV/makehuman/data/3dobjs/base.obj" -o /tmp/mh08-v18.obj
node assets-src/rebase-male-head-v18.mjs extract RELEASE_V17/public/models /tmp/head-v18
blender -b --factory-startup --python-exit-code 1 \
  --python assets-src/characters/reconstruct_male_head_v18.py -- /tmp/head-v18 /tmp/mh08-v18.obj
node assets-src/rebase-male-head-v18.mjs inject RELEASE_V17/public/models /tmp/head-v18 /tmp/head-v18-glb
```
