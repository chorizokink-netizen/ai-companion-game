# Activities v11 · Blender source

The optional, per-activity bundles continue to share the existing humanoid
rig. Motion-only GLBs contain keyed bone rotations, pelvis placement and
prop sockets. The woman and man use separate motion where seating or grip
clearance differs; the browser requests only the selected variant.

- Cooking: `hand-grip-v11.py` bakes a wrapped phalanx grip and opposed thumb
  against the existing beech spoon.
- Chess: `game-seat-v11.py` seats the pelvis on the chair, plants each foot and
  supports the resting elbows. The table advances 0.17 m from the v10 chess
  position while the board and piece contact coordinates stay fixed.
- Movie: `movie-seat-v11.py` matches the center sofa cushion and backrest.
  The bowl and lap blanket share the sofa-space pose.
- Tea: `tea-window-v11.py` creates the armchair, cup and tea steam and
  bakes the window-facing pose and sipping motion. The existing room
  furniture and evening window art remain on their current assets.

Rebuild the tea asset and manifest from the repository root:

```sh
blender -b -t 3 --python assets-src/tea-window-v11.py -- /tmp/tea-v11 props
node assets-src/meshopt.mjs /tmp/tea-v11/tea.glb public/models/activities/tea.glb
blender -b assets-src/characters/humanoid.blend -t 3 \
  --python assets-src/tea-window-v11.py -- public/models/activities motion
python assets-src/manifest-activities-v11.py
npm run check:models
```

New authored geometry, alpha textures and motion are dedicated under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
