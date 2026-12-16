# Faces v17

- The portrait lineup uses the chestnut **Bob** from the approved v13
  `emotions-woman` sheet, not the tied review hairstyle. The restored crown
  and outline use the archived groom; a Blender-only lower hem fade softens
  the ends without moving the card silhouette. The side-by-side proof uses the
  actual pinned v13 build, the same dye, framing, light and joy pose.
- Six complexions keep their range with a warmer neutral underlayer, rather
  than the v16 cool cast or a heavy orange tint. Existing v14–v16 selections
  migrate to the corresponding shade. A restrained cheek/nose blush and
  base-map detail stay local to the skin.
- Blender's male refinement brings the side/lower cheek and vermilion
  contours back without flattening the different identities. Fitted body
  streams, signed customization and expression tracks are rebased onto the
  same face coordinates; the five outfits, limb fitting, teeth and unrelated
  female channels and original animation tracks are preserved.
- The same skinned stubble cage uses a darker fine-fiber Blender atlas with a
  faded perimeter. Both the fiber layer and its faint root tint are turned
  off by the existing clean-shaven option.
- Room styles, decoration controls, initial optional requests and the
  cinema/tea furniture and contact points are unchanged.

For the comparison, build the released `life-v13` checkout with
`VITE_V13_REVIEW=1 npm run build`, serve it locally on a second review port,
and pass its URL in `REFERENCE_URL`. Build v17 with `VITE_V17_REVIEW=1`,
then run `node scripts/review-v17.mjs` to verify the four requested images.
