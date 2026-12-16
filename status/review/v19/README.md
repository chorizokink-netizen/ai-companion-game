# Man v19 · mobile review

| Image (390 × 844) | Check |
| --- | --- |
| [MPFB2 and our neutral geometry](mpfb2-v19-neutral.jpg) | Pristine MPFB2 versus the final game face with zero deformations, rendered as matte clay under the same Blender lights and camera. |
| [All five male faces](faces-man.jpg) | Actual game, neutral mouth, same warm complexion and lighting for each saved identity. |
| [Mouth close-up](mouth-close.jpg) | Closed seam, level corners, separate upper and lower vermilion, and the shorter nasal tip. |
| [Five male expressions](emotions-man.jpg) | Actual game: joy, sadness, surprise, thought and shy smile. |

The old rest mesh still produced the uneven seam in clay with no active
morphs. In addition, the old male idle left Smile at up to 0.10 even with
the lip slider and conversational emotions at zero. The v19 fix addresses
the anatomy and that animation sample separately. It also reapplies the
cached face selection after Three's whole-array track sample, so the mixer
cannot momentarily overwrite the appended age/identity weights. The four
alternate male presets were conditioned in Blender so they retain distinct
contours without pinching the eye openings or doubling cheek folds. The
real game was tested for zero neutral oral weights, stable preset values over
consecutive frames, signed sliders, blink, and a chat-triggered expression.

See [rest sculpture](../../../assets-src/characters/MALE-HEAD-V19.md),
[oral shapes](../../../assets-src/characters/MALE-MOUTH-V19.md),
[alternate identities](../../../assets-src/characters/MATURE-MALE-V19.md),
[vermilion bake](../../../assets-src/characters/VERMILION-V19.md),
and [pristine control provenance](../../../assets-src/characters/HEAD-CONTROL-V19.md).
