# Face v6
Authored and baked headlessly in Blender 4.3.2. The MakeHuman MH08 base used
by the shipped models already uses the full male or female gender modifier
and the 25-year base age. The official MakeHuman 25→90 age span contributes
5/65 (male) and 4/65 (female); Blender BVH transfers its facial deltas onto the
mobile topology and protects the eye aperture and shared hairline. A local
sculpt adds masculine jaw/brow/neck/anterior larynx and fuller eyebrow density;
the female cheeks and jaw get more defined adult planes. No AI-generated
model, texture or image was used.

The male stubble root-shading is baked into the existing diffuse. A separate
semi-transparent `Male_Beard_V6` patch carries short fibers on the already
skinned face cage, retaining garment-independent fit and all six facial targets.
It reuses the body’s weight-animation sampler on each clip targeting the face.
The binary transport updates fitted skin and facial accessors in place, does
not resample motion, or change index order, UVs or joint weights.

## Rebuild
1. Install the existing asset-package Node dependencies in `assets-src`.
2. Run `node face-io.mjs extract ORIGINAL_MODELS INTERMEDIATE`.
3. Place the original `base.obj` and three `*-young.target` files from the
   repository CC0 inventory together. Add the three `*-old.target` files
   below in a second directory. Run:
   `blender -b -t 4 --python face_v6.py -- INTERMEDIATE ORIGINAL_CC0 OLD_TARGETS`
4. Run `node face-io.mjs inject ORIGINAL_MODELS INTERMEDIATE OUT_MODELS`,
   then use the mobile packaging pass to pack textures and compress geometry.

## New third-party inputs (all CC0 1.0; not shipped as loose files)
Pinned upstream: `https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/targets/macrodetails`.

| File | SHA-256 |
| --- | --- |
| `asian-male-old.target` | `36dc5a3a135ded33885e814806b0e3668ca5bf44bddcebdee48ae75ae68bc3d3` |
| `caucasian-male-old.target` | `b0d2b1d58cba0358af59833740e70229265f7da1c20a11240f4123b7192cfd6d` |
| `caucasian-female-old.target` | `6560982486c4b1a7a0b1d82b0ad3f09770c16b4f87c8f949537dc9cfc941a0b0` |

The new beard fibers are original Blender-baked maps; the stubble root
diffuse is derived from the previously listed CC0 `young_asian_male` skin.
