# Avatars Fast · v10 → fast

Measurements are exact file bytes, not browser estimates. **Source** is the GLB in `public/avatars/`; **built** is the further-compacted GLB actually fetched by the game. The v10 build was already compressed, so the real transfer reduction is smaller than the source reduction.

| Avatar | Source v10 | Source fast | Source reduction | Built v10 | Built fast | Transfer reduction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Mira | 1,969,316 | 970,820 | 50.7% | 686,132 | 610,920 | 11.0% |
| Marko | 1,821,820 | 908,756 | 50.1% | 668,280 | 583,372 | 12.7% |

In Blender, 321 garment-concealed skin faces were removed on Mira and 170 on Marko. The skin color uses WebP 2048×2048 resampled from the accepted v10 atlas; other maps are no larger than 1024 px. All 52 ARKit, 15 Oculus and 4 call targets are present on the main skin in both source and built files. Geometry is meshopt compressed. See the [source GLB audit](model-check.json).

## Poster handoff

The still is the first actual draw of each new 3D avatar, before greeting movement, composited with the same game background, lighting and camera. The gentle smile is in the rig's Blender rest shape, not painted into the poster. No gameplay or crossfade code was changed. Use the same centered cover fit as the game backdrop, prefer WebP, and request only one matching resolution/format.

| Avatar | 390×844 | 1170×2532 |
| --- | --- | --- |
| Mira | [WebP](../../../public/avatars/mira-poster.webp) · [JPG](../../../public/avatars/mira-poster.jpg) | [WebP](../../../public/avatars/mira-poster%403x.webp) · [JPG](../../../public/avatars/mira-poster%403x.jpg) |
| Marko | [WebP](../../../public/avatars/marko-poster.webp) · [JPG](../../../public/avatars/marko-poster.jpg) | [WebP](../../../public/avatars/marko-poster%403x.webp) · [JPG](../../../public/avatars/marko-poster%403x.jpg) |

## Actual game comparison

- **Mira:** [before](mira-before.jpg) · [after](mira-after.jpg)
- **Marko:** [before](marko-before.jpg) · [after](marko-after.jpg)

The close-ups match the same posed camera with 1.62× zoom. They were captured in a 390×844 Chromium mobile viewport at DPR 3 and saved at 390×844. The portrait uses the game's two-band renderer: the face was rendered at 3× and the lower body at the existing 1×. We inspected both close-ups for eye, brow, lip, stubble and hair-edge definition. Production preview also loaded the exact built hashes and exercised happy, surprised, sad and thinking for each avatar using a local call fixture. No physical phone timing is claimed.

[Capture evidence](capture.json) · [Rebuild the assets](../../../assets-src/talkinghead/AVATARS-FAST.md)
