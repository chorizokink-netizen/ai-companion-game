# Activities v10 avatar refinements

The existing CC0 source remains unchanged. Blender fits the phalanx
hinges to each body, reduces palm width and finger length, and shortens
the index more than the other fingers. Skin weights, UVs, face shapes
and the wrist anchors are unchanged. Identical edits apply to all fitted
skins so switching outfit cannot restore the old proportions. The glTF
transport offsets old clips’ absolute finger tracks by the revised local
bind positions; new activity clips can use rotation only for digits.

Measured along the center of the palm, wrist to furthest finger, both
sides averaged: woman 17.04 → 14.89 cm, man 21.87 → 18.32 cm.
Index digit-weighted spread: woman 7.20 → 5.52 cm, man 8.07 → 5.93 cm.

The existing Blender groom preserves the authored shapes. Short,
overlapping scalp-following cards add a low-opacity gradient ahead of
the dense edge (without shifting the haircut). Filament starting points
and tips fade over multiple atlas texels. The same color and normal maps
remain shared between the styles and the existing depth/feather passes.

From the repo root, after installing `assets-src` dependencies:
```sh
node assets-src/characters/hand-idle-v9-io.mjs extract V9_MODELS /tmp/hand-v10
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
  --python assets-src/characters/hand_proportions_v10.py -- /tmp/hand-v10
node assets-src/characters/hand-idle-v9-io.mjs inject V9_MODELS /tmp/hand-v10 /tmp/hand-packed --proportions-v10
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
  --python assets-src/characters/groom_hair_v8.py -- /tmp/groom-v10 --feathered-hairline
node assets-src/pack-hair-v8.mjs /tmp/hand-packed /tmp/groom-v10 /tmp/actor-packed --feathered-hairline
```
Overlay the outfit GLBs from `hand-packed`, the actor GLBs and avatar
metrics from `actor-packed`, and the corresponding manifest entries.
