# Stock MPFB2 facial performance for v20

The neutral is the separate untouched MPFB2 facial transfer. This pass only
adds **relative** facial shape keys at zero default weight. The sole source
of shape displacements is MakeHuman Community's [CC0 functional asset
packs](https://static.makehumancommunity.org/assets/assetpacks.html#functional-asset-packs):
`faceunits01` (stock Apple ARKit units) and `visemes02` (stock Meta/OVR
speech shapes). The pack manifests are checked for CC0 individually and
`performance.json` emitted by Blender records filenames, hashes and authors.
The five app emotions combine the existing units at modest weights; these
are combinations of upstream stock deltas, not hand-sculpted substitute
poses nor an assertion that the five app presets ship upstream.

```sh
WORK=/tmp/mpfb2-v20
mkdir -p "$WORK"
curl -fL https://files2.makehumancommunity.org/functional/faceunits01.zip -o "$WORK/faceunits01.zip"
curl -fL https://files2.makehumancommunity.org/functional/visemes02.zip -o "$WORK/visemes02.zip"
node assets-src/pack-stock-performance-v20.mjs extract "$NEUTRAL_MODELS" "$WORK/bake" - "$NEUTRAL_MAN_GLTF"
blender -b --factory-startup --python-exit-code 1 \
 --python assets-src/characters/stock-performance-v20.py -- "$WORK/bake" \
 "$MPFB2_FACE_MAP" "$MPFB2_ATTACHMENT_MAP" "$WORK" "$WORK/performance.blend"
node assets-src/pack-stock-performance-v20.mjs inject "$NEUTRAL_MODELS" "$WORK/bake" "$OUTPUT" "$NEUTRAL_MAN_GLTF"
```

The optional last argument is the male GLB with the final stock eye,
lash, brow and teeth neutral registration; if it is omitted, the packer
uses the male GLB in `NEUTRAL_MODELS`. The two Blender registration maps
come respectively from the v20 face graft and the matching stock attachment
fit. Lashes use MPFB2's matching helper strips, teeth follow separate stock
upper/lower helper maps, and the same face units move the brow geometry
together with the skin. The five wardrobes use the same head deltas at
matching bind coordinates. Removed face targets are male only. The shared
life pack's female facial targets and all skeletal clip samples are not
changed.

The GLB transport encodes only the new deltas as glTF-standard signed
normalized integers (0.031 mm position precision). Skin, bind geometry,
rig, UVs and textures are not changed by this pass.
