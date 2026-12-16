# Live call grooms

These are Blender-authored geometry, not generated imagery. The cap is opaque
and fitted against the existing scalp in its rest pose. Flow is defined by
hand-shaped curves, overlapping locks, tapered edge fibres and vertex colors.
There are no external textures, or new rig or facial dependencies.

Reproduce from repository root with Blender 4.x:

```sh
out=/tmp/tykho-call-grooms
mkdir -p "$out"
node assets-src/talkinghead/transport.mjs prepare public/avatars/mira.glb "$out/mira-rest.glb"
node assets-src/talkinghead/transport.mjs prepare public/avatars/marko.glb "$out/marko-rest.glb"
blender -b -t 4 --python assets-src/talkinghead/hair/build_mira_call_hair.py -- "$out/mira-rest.glb" "$out/raw"
blender -b -t 4 --python assets-src/talkinghead/hair/marko_call_hair.py -- "$out/marko-rest.glb" "$out/raw"
for file in "$out"/raw/*-hair-*.glb; do
  node assets-src/talkinghead/hair/pack_call_hair.mjs "$file" "public/avatars/$(basename "$file")"
done
node scripts/check-call-hair.mjs
```

The optional Blender `--preview` flag writes portrait previews.
Runtime uses the inverse of the authored Head node's rest transform to bind
the whole glTF hierarchy to the live Head bone, preserving child
dequantization transforms. Restoring the default style restores the original
layer visibility. The assets are immutable and load on selection only; they
are not added to the call start or service-worker install payload.
