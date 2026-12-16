# Man v18 · mobile review

| Image (390 × 844) | What to inspect |
| --- | --- |
| [Five faces](faces-man.jpg) | All five shipped identities with the same warm complexion, light, outfit and camera. |
| [Close stubble](stubble-close.jpg) | The same head with and without the layer of short directional hairs and soft gray beard shadow. |
| [Profile](male-profile.jpg) | Shaved side and three-quarter views expose the nasal bridge, lip contour, ear relief, jaw and chin. |
| [v17 versus v18](man-v17-v18.jpg) | Pinned build of `faces-v17` (`da95d165`) and v18 with identical camera, framing, dye and light. |

These are captured from the running game at the iPhone 13 viewport, not mock-ups.
The [capture script](../../../scripts/review-v18.mjs) exercises the five identities,
both beard options, the six slider endpoints, blink and a live chat smile.
[Model verification](../../../scripts/check-man-v18.mjs) compares the original
v17 streams: 111 male morph position streams and 32 facial/body clips are
unchanged; the women's model and meshes, men's clothes and room assets are unchanged.
The production default men's GLB is 1,359,128 B, down from 1,447,460 B.
All three alternative men's hair styles and optional room/activity packs still load separately.

Blender recipes: [head reconstruction](../../../assets-src/characters/MALE-HEAD-V18.md),
[hair](../../../assets-src/MALE-CROP-V18.md), [stubble](../../../assets-src/STUBBLE-V18.md).
