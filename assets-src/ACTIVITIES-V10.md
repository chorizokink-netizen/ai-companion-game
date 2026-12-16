# v10 activity props

All geometry, material values, steam alpha pixels and steam keys in this set are
originally authored in Blender and dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No imported
textures, models, or generated imagery are used. Rebuild with:

```sh
blender -b -t 3 --python assets-src/build-activities-v10.py -- /tmp/activity-props
for activity in cook game movie; do
  node assets-src/meshopt.mjs "/tmp/activity-props/$activity.glb" "public/models/activities/$activity.glb"
done
```

- `activities/cook.glb`: `CookBoard` and `CookPot` sit on their local origins.
  `CookKnife` and `CookSpoon` have grip origins, tips in local −Z, and positive Y
  up. Switch visibility between `CookCarrotWhole` and `CookCarrotSlices` at the
  cut. Four pairs of soft steam cards cycle above the pot rim in the 3 s `CookSteam` loop.
- `activities/movie.glb`: `MovieBlanket` is draped in actor-floor space, +Z
  facing the actor's knees; `MovieBowl` has an origin on the graspable rim and
  its main mass extends in positive X.
- `activities/game.glb`: `GameBoard` has a center/underside origin and its
  playing surface is 0.021 m higher. `GamePiece` has a neck/grip origin, 0.024 m
  above its foot; its playing squares remain free of static pieces.

## Motion and mobile loading

Motion GLBs contain only baked armature and accessory tracks, with no geometry
or textures. Tool poses and arm motion share a single clock. Each stage requests
its own props when entered; once loaded, the parsed files can be reused when the
player returns. Paint and tea retain their original animations and props.

```sh
blender -b assets-src/characters/humanoid.blend -t 3 \
  --python assets-src/activity-motion-v10.py -- public/models/activities
python assets-src/manifest-activities-v10.py
npm run check:models
```

The world-space counter and chessboard coordinates in the manifest must match
the Blender bake; see `STATIONS`, `COOK_POT` and `GAME_A/B` in the motion source.
The movie blanket uses sofa orientation and the television point light adds a
slow luminance variation on the actor without downloading or decoding video.
