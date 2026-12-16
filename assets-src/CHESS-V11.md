# Chess v11 chair contact
`game-seat-v11.py` adds a 10 s loop on the existing Blender armature, with
separate hip elevations and fitted finger rotations for woman and man. The
piece still follows the V10 square-to-square path, including the return move.
The armature and pawn use the existing room anchor, but the chess tabletop is
0.17 m closer to the seat center; the board stays in its original location.
The seat pad is at Y = 0.4495 m and the table at Y = 0.749 m in glTF world space.

Rebuild after opening `assets-src/characters/humanoid.blend`:
```sh
blender -b assets-src/characters/humanoid.blend --factory-startup -t 3 \
    --python-exit-code 1 --python assets-src/game-seat-v11.py -- public/models/activities
python assets-src/manifest-activities-v11.py
npm run check:models
```

The left forearm has a persistent support point during the loop. The other
elbow rests while thinking, lifts for the pawn, and returns. Moving the pawn
uses the actual v10 index/thumb rest geometry, not the pre-proportion Blender
finger positions. Fixed IK targets hold the soles level independently of the
hip, which sits over the rear half of the padded seat.
