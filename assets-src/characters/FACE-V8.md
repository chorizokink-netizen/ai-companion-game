# Face v8: bilateral eyelids and speech pose

The separate glTF morph names are retained for inspection and compatibility.
The runtime applies the very same blink weight to both each frame. In Blender,
the two lid targets are matched with their opposite-side counterparts in rest
space, gently closed onto their lower margins, and exported to the base skin,
each outfit's identically fitted skin and the existing lashes. The rest eye
shape, eyeballs, socket fit and male beard are unchanged.

The male and female denture meshes use beveled, continuous incisal edges and
subtle ivory shades modeled in Blender; the runtime retains the same
`Mouth_Open` target, Head weight and animation bindings. At live speaking
volume jaw opening is capped at .49 and the side shapes are attenuated; the
speech RMS input is unchanged. The female brow contours are thinned and fitted
back to the skin surface; the jaw narrows softly toward the chin and the
lips retain a fuller neutral shape. The lower-lip tone adjustment in the
original female skin atlas lifts the distracting cast without covering
original facial detail or adding stubble.

## Rebuild
1. Install the existing asset-package Node dependencies in `assets-src`.
2. Run `node assets-src/characters/face-v8-io.mjs extract V7_MODELS /tmp/face-v8`.
3. Run `blender -b -t 4 --python assets-src/characters/face_v8.py -- /tmp/face-v8`.
4. Run `node assets-src/characters/face-v8-io.mjs inject V7_MODELS /tmp/face-v8 V8_FACE_STAGE`.
5. Use the v8 mobile packer to combine the results with the Blender hair exports
   and rebuild the final file and runtime triangle manifest.

No new third-party materials or textures are authored. The source female skin
and eyebrow remain derivatives of the previously documented CC0 MakeHuman
assets; tooth meshes, enamel colors and face adjustments are Blender-authored
here. The old denture atlas is no longer shipped in the v8 character GLBs.
