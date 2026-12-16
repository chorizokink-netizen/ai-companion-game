# Blender lounge capsule
The three lounge choices are `sweater`, `home` (short tee over an exposed long sleeve), and `hoodie`. Formal and sportswear remain separate. The shell's dye remains the apparel color slot; cuffs, undersleeves and hoodie drawstrings keep their contrast after changing the swatch.

The v8 CC0 sweater supplies the cut seam and four-influence avatar weights. Blender welds the UV splits into a simulation cage, pins the neckline, shoulders and cuffs, and drapes each variant over the corresponding full body collision form for 24 frames. Knit, cotton and fleece use distinct mass and bending stiffness. The fit is projected against the collider and travel is limited locally to preserve baked animation clearance. Cycles bakes three tangent-space fabric normal swatches, not lighting. The clean crew collar, rolled waistband, hood, cords and pocket are Blender meshes; the camera never loads a separate mesh or texture request for them.

To rebuild from unchanged v8 (or the cumulative staging copy before wardrobe replacement):
```sh
node assets-src/pack-wardrobe-v9.mjs extract BASE_MODELS WORK
OPENBLAS_NUM_THREADS=2 blender -b assets-src/characters/humanoid.blend -t 4 \
  --python assets-src/characters/wardrobe_v9.py -- WORK
node assets-src/pack-wardrobe-v9.mjs pack BASE_MODELS WORK OUT [INPUT_AVATAR_METRICS]
```
Copy the six outfit GLBs and manifest from OUT to the staging models tree, and move `OUT/avatar-metrics.json` into `assets-src/`. Formal, sport, room and actors are retained from BASE_MODELS, not rebuilt. Repacking over an existing v9 staging tree retains its fitted skin for each corresponding outfit; the initial shaping inputs should still be extracted from v8. These outfits reuse the same v8 fitted-skin masks; the packer preserves the face channels and skin bind pose while remapping shirt joint indices by name.
