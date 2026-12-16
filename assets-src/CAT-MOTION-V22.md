# V22 cat sleep, pet response and hand contact

Original Blender motion work, building on the licensed [v22 cat source](CAT-V22.md).
No AI-generated images or motion. The mobile app uses a static proof camera only if
the review build is explicitly enabled; the shipping file is one optional GLB.

```sh
WORK=/tmp/cat-v22
mkdir -p "$WORK"
# CAT_BLEND is the rebuilt one-tail cat-rig-v22.blend (see CAT-V22.md).
blender -b "$CAT_BLEND" -t 4 --python-exit-code 1 \
 --python assets-src/cat-motion-v22.py -- "$WORK/cat"
blender -b "$WORK/cat/cat-motion-v21.blend" -t 4 --python-exit-code 1 \
 --python assets-src/cat-contact-v22.py -- "$WORK/contact.json"
node assets-src/pet-palms-v22.mjs public/models "$WORK/palms.json"
blender -b assets-src/characters/humanoid.blend -t 4 --python-exit-code 1 \
 --python assets-src/pet-cat-v22.py -- "$WORK/contact.json" "$WORK/palms.json" "$WORK/pet"
node assets-src/pack-cat-v22.mjs "$WORK/cat/cat-v21.glb" "$WORK/pet/pet-cat-v22.glb" "$WORK/cat-v22.glb"
node scripts/check-cat-motion-v22.mjs "$WORK/cat-v22.glb" "$V21_CAT_GLB" "$WORK/contact.json" "$WORK/pet/pet-cat-v22.json"
```

`cat_petting`, `pet_cat_woman`, and `pet_cat_man` all run 3.6 s.
Independent `cat_purr` stays as in v21. The predefined contact intervals
are 0.96–1.56 and 1.83–2.44 s; fixed review phases 0.35 and 0.59 lie inside
both the human palm contact and the cat's closed-eye arch. At phase 0 the
avatar hand rests on the thigh and the cat is seated. Both use the same
v21 sofa anchors and yaw. The narrow toe/jaw support skin is sampled from
the evaluated sleeping mesh, not estimated by the bone pivot.

Blender applies the contact pose to the actual skinned cat dorsum and
samples the shipped fitted human palm bind weights. Animation transport uses
glTF core signed-short normalized quaternions/weights only on new or
re-authored clips. Unchanged v21 per-bone channels keep exact float samples.
