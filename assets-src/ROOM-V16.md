# Room v16

The original apartment stays the unselected look. Open **Оформити кімнату** from
the couch icon in the room or in Settings. Choosing a style loads one small
Blender swatch GLB, applies its colors and PBR textures to the room's authored
material roles, and sets the matching light palette. Geometry, baked lightmap
UVs, all walk routes and seats aren't replaced. Cinema and tea cushions take
the selected palette without changing their contact or animation.

- **Тепла скандинавська:** oatmeal walls, light wood, linen and warm diffuse light.
- **Сучасна темна:** graphite paint, dark ash, blue-gray textile and cooler fill.
- **Затишна з рослинами:** sage color, oak, moss-green fabric and rear-shelf vines.

Five decoration toggles work independently of style. Each loads its own
Blender GLB only the first time selected. Based on the authored scene, the
placements keep clear of all 30 directed movement routes (closest tested
clearance >0.83 m). The added lamp replaces the original lamp only while
placed, and the optional picture replaces the print in that wall bay.
Preferences stay on-device and the previously selected assets survive staged
offline updates. A fresh room doesn't request any of the eight optional GLBs.

The female hair revisions are Blender-authored atlas refinements, not new
hairstyles. Stubble uses a gently faded Blender alpha atlas; male profiles can
select clean-shaven in the face tab. Neutral six-tone values migrate prior
favorites without resetting avatars. Both character GLBs became smaller; the
existing rig, facial overlays and active animation pack weren't replaced.

Rebuild the optional manifest with `python assets-src/manifest-room-v16.py`.
Use `node --test`, `node scripts/check-models.mjs`,
`node scripts/check-decor-v16.mjs` and the PWA lifecycle audit for verification.
To recreate phone shots, build with `VITE_V16_REVIEW=1 npm run build` and run
`node scripts/review-v16.mjs`. Its empty-gallery camera and debug attributes
are excluded from regular release builds.
