# Hairline v9

Rebuild from the MakeHuman head/scalp and original Blender groom (no new external assets):

```sh
blender -b assets-src/characters/humanoid.blend --factory-startup --python-exit-code 1 \
  --python assets-src/characters/groom_hair_v8.py -- /tmp/groom-v9 --soft-hairline
node assets-src/pack-hair-v8.mjs public/models /tmp/groom-v9 /tmp/groom-packed --soft-hairline
```

The Blender flag preserves the eight authored shapes and their dye-neutral palette.
It lays out uneven sub-lock starts across the coverage atlas and combed-back
front geometry, rolls opacity off at the roots and tips, and saves the real
Blender strand curves alongside the cards. The RGB and alpha remain in one
shared atlas per actor. No opaque cap, random screen-space dither or extra
texture is added. The renderer reuses the active card geometry for an opaque
depth core and a complementary blended edge pass. Both passes share the
baked maps and receive the same hair swatch. This keeps intermediate coverage
on the non-MSAA mobile canvas as well as on multisampled canvases.
