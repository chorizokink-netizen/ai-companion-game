# Male facial contour refinement

A narrow fitted-space Blender sculpt smooths the lower and lateral cheek,
and reduces the projection and thickness of the lips around the existing
mouth line. The selected identity, smile, closing lip line, ear, eye/lash,
nose-bridge and neck landmarks remain authored by their original channels.
Women are not processed. The stock male shape is corrected too, without
loading a new optional file.

Blender applies the same edit to the core male geometry and each of the five
outfits' fitted skin meshes and then rebases linked beard, customization and
expression shape keys. The existing teeth and their open-mouth track are left
in place. The front-most closed lip is still ahead of the original tooth row;
the male lip slider retains a visible range, at a restrained amplitude.
Decoded female accessors, indices, garment meshes and all movement animation
times, targets and channels were checked unchanged against the approved v16.

Rebuild into a staging directory:

```sh
node assets-src/rebase-male-face-v17.mjs extract public/models /tmp/male-v17-rebase
blender -b --factory-startup --python-exit-code 1 \
  --python assets-src/characters/face_shaping_v17.py -- /tmp/male-v17-rebase
V17_MAN_BASE=/tmp/stubble-v17/man.glb \
  node assets-src/rebase-male-face-v17.mjs inject public/models /tmp/male-v17-rebase /tmp/male-v17-final
```

Use the **v16 input models** for the geometry rebuild; do not apply this
correction twice. The optional atlas-only `V17_MAN_BASE` stage carries the
new stubble image but must retain the exact v16 topology and vertex order.
