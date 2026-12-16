# v17 reference bob

The approved woman in `status/review/v13/emotions-woman.jpg` uses the
`Hair_F_Bob` card groom and chestnut swatch `#56311f` in the room. It is not
the tied groom shown on the later customization sheet. The source avatar in
the v13 release `676d474` has SHA-256
`11ed0ee79301c2bf34620d4f752ed91da51743791469ec70ebf4e96cb812248c`.

V17 restores that exact bob's positions, normals, triangles, UVs and both
shared dye/normal atlases. It uses the original volumetric crown card stack
and forehead coverage; no procedural or imported replacement was added.
In Blender, only 263 of 4,424 vertices at the bottom of the chin-length hem
were touched for a quieter matte tint and a softer alpha edge; the cut and
silhouette remain geometrically identical to the v13 reference. The other
three options keep their existing v16 card meshes and share the restored
atlas. All non-hair geometry and face controls are unchanged. Production
keeps only the selected default Bob and one atlas in the startup avatar;
the other coiffures still load independently when chosen.

```sh
git show 676d474:public/models/woman.glb > /tmp/approved-v13-woman.glb
node assets-src/restore-bob-v17.mjs extract /tmp/approved-v13-woman.glb /tmp/v17-bob
blender -b --factory-startup --python-exit-code 1 \
    --python assets-src/characters/bob_finish_v17.py -- /tmp/v17-bob
node assets-src/restore-bob-v17.mjs inject /tmp/approved-v13-woman.glb /tmp/v17-bob \
    public/models/woman.glb /tmp/v17-bob/woman.glb
```

Overlay the output avatar and refresh its model manifest size and SHA-256.
