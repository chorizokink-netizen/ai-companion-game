# v24 deferred speech expressions

This optional GLB holds eight Blender-authored **relative poses** for
both avatars, registered to the existing neutral without changing their
startup models, expressions, blinks, paint, skin tones, or teeth.
Channels are `Viseme_A`, `Viseme_E`, `Viseme_I`, `Viseme_O`, `Viseme_U`,
`Viseme_MBP`, `Viseme_FV`, and `Viseme_Rest`. Male Rest is the exact current neutral; female Rest closes the
forward lip rolls without changing facial bind or dental rows. Set old three-channel mouth motion to zero while these shapes
drive speech. The Blender poses describe articulation, not timing.

The sources use the official [MakeHuman visemes02 pack](https://files2.makehumancommunity.org/functional/visemes02.zip),
SHA-256 `a69ab6fb95ddd5f56f70acc7e859f5f9c6ae613c527d577ea1571eff2183d29e`.
Each selected target's original file, author and CC0 status is independently
checked against the pack catalog and recorded in the Blender audit; only
the original CC0 shape deltas are imported. The fitted woman's head is
registered through shared hm08 facial UV coordinates; independent
dental motion respects her fitted lower jaw. The man uses the authoritative
v20 stock binding (same topology in v22), with small lip-safe adjustments
to retain open A and round O, and his conforming optional beard shell is
projected onto the actual final skin pose. E is slightly open and spread,
I narrower and higher, O rounded/open, U smaller and more projected,
M/B/P closed, F/V lower lip rolls toward the upper incisors. No generation
or external third-party textures were used.

## Replay

First reproduce the source and stock neutral registration as in
[`MALE-GRAFT-V20.md`](MALE-GRAFT-V20.md) and
[`STOCK-FACE-V20.md`](STOCK-FACE-V20.md); the unchanged native donor and
original v20 registration are reused. Extract v22 or better runtime model
buffers, run Blender, then pack the deferred file:

```bash
node assets-src/pack-visemes-v24.mjs extract "$MODELS" "$WORK"
blender -b --factory-startup --threads 4 --python-exit-code 1 \
 --python assets-src/characters/build_visemes_v24.py -- \
 "$WORK" "$MPFB2_OBJ" "$V20_BODY_MAP" "$V20_ATTACHMENT_MAP" "$VISEMES_ZIP"
node assets-src/pack-visemes-v24.mjs pack "$WORK" "$OUT"
```

The Blender stage records the full neutral and all shape key endpoints
in `viseme-v24-review.blend`, and reports exact male rest, female closure, active sample
counts, per-key amplitudes and source hashes in `viseme-v24-audit.json`.
The pack contains only sparse geometry carriers `FaceVisemesWomanBody`,
`FaceVisemesWomanTeeth`, `FaceVisemesManBody`, `FaceVisemesManTeeth`, and
`FaceVisemesManBeard`, all optional. The transport script only packs
the baked Blender positions and normals into the glTF carrier.
