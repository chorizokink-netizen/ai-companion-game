# Rocketbox wardrobe

| Companion | Day outfit 1 | Day outfit 2 | Day outfit 3 | Night, 22:00–06:00 |
| --- | --- | --- | --- | --- |
| Mira | [Printed grey tee](mira-tee.webp) | [Forest-green knit](mira-forest.webp) | [Light collar shirt](mira-linen.webp) | [Plum pajama top](mira-lounge.webp) |
| Marko | [Beige sweater](marko-tee.webp) | [Dark tee](marko-charcoal.webp) | [Plaid shirt](marko-check.webp) | [Slate pajama top](marko-lounge.webp) |

Native call viewport **390 × 844 CSS px, DPR 3**, 1170 × 2532 files. The body, cut, skin, rig and original GLBs are unchanged: Mira **1,546,008 B**, Marko **1,583,412 B**. Collar, seams, ribbing, buttons, pockets, plaid and piping are hand-authored on their original Cloth UVs in Blender; not an image-generation workflow. Each alternate color map is a separate 1024 × 1024 WebP. The renderer requests only the selected outfit texture; the default is embedded. The wardrobe menu previews are separate lightweight stills, not textures.

Night mode starts in pajamas at 22:00 local time and restores the chosen daytime outfit from 06:00. Day selections are separate per cast and survive reloads. Incoming calls use the selected outfit's transparent portrait against the current room and never need to fetch a wardrobe texture until the live call starts.

- Paint source: `assets-src/talkinghead/rocketbox-wardrobe/`
- Review: `scripts/review-rocketbox-wardrobe.mjs` (Vite --mode review)
- Incoming/current outfit and lazy loading: `scripts/verify-rocketbox-wardrobe.mjs` (production build)
- [Capture audit](capture-audit.json)
