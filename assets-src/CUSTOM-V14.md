# Avatar customize v14

- **Face:** five presets for each avatar, each a combination of six signed
  Blender shape keys: eye shape, nose, lips, jaw, eyebrows and apparent age
  (25–45). Saved slider values are independent. Named speech/blink and v13
  emotion targets stay intact and are layered with the new keys; the original
  models, materials, animation GLBs and all ten fitted outfit assets are reused.
- **Build:** lean, medium and fuller use one continuous Blender-derived
  rest-space deformation for both the fitted skin and wardrobe. That keeps the
  original fit as the silhouette changes. Head, hands and feet are protected.
  Tests compare all ten outfits against their baseline in Blender and sample
  the torso/waist in-game on both body rigs. See `characters/PHYSIQUE-V14.md`.
- **Height:** 166–184 cm. Vertical-only height fitting preserves the v13
  horizontal walk trajectory; stage contacts use the existing Blender clip
  targets. The Blender rig and shipped clip measurements are checked with
  `node scripts/check-height-v14.mjs`: in the samples, foot and stage prop
  placement stayed unchanged and wrist contact moved no more than 0.21 mm.
- **Skin:** six consistent underlying complexions; pores, localized lip color,
  and soft warm backscatter remain, without baking different color patches
  into the player-selectable complexion.
- **Startup:** no added 3D download on a default avatar. The six-key carrier
  for both avatars is **198,100 bytes** and is requested when opening Face
  or loading a saved non-default face. The body and height controls require
  no model download. A customized saved face is also cached by the PWA.

Run `node --test`, `node scripts/check-height-v14.mjs` and
`npm run check:models`. Use `VITE_V14_REVIEW=1 npm run build` then
`node scripts/review-v14.mjs` for screenshots and the editor-to-room
mobile audit. The review camera and instrumentation are absent from normal
production builds.
