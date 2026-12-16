# Optional rooms: five original decor models

The five optional pieces are standalone Blender 4.3 models, each with a
material-only look and no third-party textures, scans, or artwork:

- `DecorPlant`: fenestrated climbing leaves and clay pot.
- `DecorLamp`: linen pleats, oak stem, and a warm diffuser.
- `DecorBookshelf`: two small floating oak shelves with cloth-bound books.
- `DecorArt`: an original landscape printed in geometric panels and inks.
- `DecorCatBed`: woven rope shell, sage cushion, and felt toy.

Models and modeling source are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

```sh
blender -b -t 3 --python-exit-code 1 \
  --python assets-src/build-decor-v16.py -- /tmp/decor-v16
for piece in plant lamp bookshelf art cat-bed; do
  node assets-src/meshopt.mjs "/tmp/decor-v16/$piece.glb" \
    "public/models/decor/$piece.glb"
done
```

All roots export at origin. Their stage offsets and wall-mounted yaw are
recorded in `public/models/manifest.json`. Both pieces attached to the wall
have a front in local +Z, into the living area after a +90° yaw. The optional
lamp and print replace their static counterparts while enabled, rather than
overlapping them. `DecorLampGlow` marks the diffuser's center for a local
light without adding a light to the transport GLB.

The models do not participate in the default room preload. Route validation
imports the same Meshopt GLBs as the web renderer and checks their world
bounds against all walking and pivot paths.
