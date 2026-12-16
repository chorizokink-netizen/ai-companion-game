# Cat motion and petting (v21)

Motion, contacts and the knitted toy are original Blender-authored CC0
assets. [Cat source](CAT-V21.md) describes the source mesh/three-coat atlas;
the combined optional GLB is fetched only if the player adds a cat.

```sh
OUT=/tmp/cat-v21
blender -b --factory-startup -t 4 --python-exit-code 1 \
  --python assets-src/build-cat-v21.py -- "$OUT"
blender -b "$OUT/cat-rig-v21.blend" -t 4 --python-exit-code 1 \
  --python assets-src/cat-motion-v21.py -- "$OUT/animation"
blender -b "$OUT/animation/cat-motion-v21.blend" -t 4 --python-exit-code 1 \
  --python assets-src/cat-contact-v21.py -- "$OUT/contacts.json"
blender -b assets-src/characters/humanoid.blend -t 4 --python-exit-code 1 \
  --python assets-src/pet-cat-v21.py -- "$OUT/contacts.json" "$OUT/humanoid"
node assets-src/pack-cat-v21.mjs "$OUT/animation/cat-v21.glb" \
  "$OUT/humanoid/pet-cat-v21.glb" public/models/pets/cat-v21.glb
```

The packaged arena units are metres, glTF +Z forward and +Y up, root at
floor contact. Motion mode contracts:

- `cat_sleep`: 5.4s, rounded relaxed curl with paw tuck and closed eyes,
  mattress anchor `[-1.75,.112,1.93]`, yaw π/2.
- `cat_walk_in_place`: 0.90s four-beat quadruped cycle at .44m/s. Cumulative
  forward distance per cycle .396m. A stance reverses the baked local paw
  coordinate against forward travel; the linear stance is locked to the
  floor in the calibrated straight-line solve.
- `cat_sofa_sit`: 4.2s stand-to-sit settling on sofa surface;
  `cat_purr`: 3.6s subtle throat/breath and eyelid motion. Same cat anchor
  `[-2.49,.441,.450]`, yaw π/2.
- `cat_rub`: 2.7s one-shot walk-by toward the actor on the cat's left of
  screen. Local root advances .430m in +Z. Actor begins at
  `[-.16,.008,2.01]`, cat begins at `[.085,.008,1.90]`.
- `cat_play`: 3.2s paw tap and follow-up with embedded moving
  `Cat_Ball` track. Ball is hidden during all other clips.
- `pet_cat_woman`, `pet_cat_man`: each 3.6s, full bone clips, nominal
  175 cm humanoid sofa anchor `[-2.47,.008,.84]`, yaw π/2. Left hand
  delivers two .164m strokes sampled from the evaluated actual cat dorsal
  surface; right hand rests on the thigh. No movie accessories.
  `pet-cat-v21.json` includes the sampled contact range (palm bone center
  9–12mm above fur, allowing for skin padding); `cat-motion-v21.json` contains
  paw error and phase metrics.

The browser pack stores the WebP coat, meshopt skin and all eight tracks
together, below 400KB. No Blender binaries are required at runtime.
