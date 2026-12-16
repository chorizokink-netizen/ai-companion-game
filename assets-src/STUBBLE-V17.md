# Close stubble v17

The beard remains the Blender-made `Male_Beard_V6` skinned overlay with the
same UV island and keys. V17 increases the opacity and slightly broadens each
individual short fiber, not the underlying skin tint. The anatomical edge
falls away across the cheek and under the jaw, with the lips explicitly
excluded. The repeated UV pattern is authored directly in Blender with
stratified spacing and no third-party imagery. Clean shaving continues to
disable the beard overlay and its root tint in the game.

```sh
node assets-src/pack-stubble-v16.mjs extract V16_RELEASE_MAN.glb /tmp/stubble-v17
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python assets-src/characters/stubble_v17.py -- /tmp/stubble-v17
node assets-src/pack-stubble-v17.mjs INPUT_MAN.glb /tmp/stubble-v17 OUTPUT_MAN.glb
```

If the neutral cheek surface is adjusted independently, transport the same
baked atlas into that corrected male model using the last command, without
rerasterizing the anatomical mask. The source atlas has 677 × 934 pixels;
its active mean alpha increases from 0.056 to 0.107 and the WebP shrinks by
1,454 bytes. All 1,456 mesh, morph, skin and animation accessors in the
atlas-only validation build are bit-for-bit unchanged.
