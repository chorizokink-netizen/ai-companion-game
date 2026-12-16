# v22 domestic cat: CC0 source and replay

The actor starts from the original **Simple Cat** quadruped by **Drummyfish**
([author's OpenGameArt release](https://opengameart.org/content/simple-cat),
2019, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)).
The exact source is the [original cat.zip](https://opengameart.org/sites/default/files/cat.zip)
(SHA-256 `266e1b999c0507afe54dd10be9720352cb1fec76298b79f442f47f0435e58e1a`).
The Blender script imports the archive's original Wavefront `cat.obj`
position/face lines, no texture pixels or material. It checks hashes for
both archive and internal OBJ. The native mesh, body with four paws and
head, is directly registered to the existing game rest coordinates and
its contours smoothed before Blender volume union and mobile decimation.
None of the old source's photo textures are included.

v22 rounds the head and belly, shortens the nose/muzzle, widens and lowers
the ear bases, softens the cheek transitions, rounds the eyes, and gives
the tail a thicker base and rounded plush tip. The compact original ginger,
silver tabby and tuxedo texture variants are procedurally re-baked against
the new surface; no external image, downloaded animation, or AI generation
is used. The output retains the v21 rig, floor origin, mesh/material IDs,
768 × 256 atlas and three UV phase offsets. The ferret-like narrow muzzle
and taller, sharper ears of v21 are not reused.

```bash
blender -b --factory-startup --threads 4 --python-exit-code 1 \
    --python assets-src/build-cat-v22.py -- "$OUT" "$DONOR_CAT_ZIP"
blender -b "$OUT/cat-rig-v22.blend" --threads 4 --python-exit-code 1 \
    --python assets-src/cat-motion-v22.py -- "$OUT"
```

The bind file has 2,722 triangles: 2,470 skin and 252 facial details,
before the separately authored toy. Contact and animation use the
same rig as v21 so previously authored walk and play remain portable.
