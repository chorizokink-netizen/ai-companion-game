# Custom v15

Each sex has five identities: the shipped neutral head and four separately
sculpted Blender head shapes. They carry different orbital positions, cheek,
jaw and chin planes, lip widths and volumes, and nasal lengths/projections.
Identity is independent of the six sliders. The older end of the age slider
adds an age-fold channel and shallow contrast following the same Blender
crease curves. Eyes, lashes, brows, teeth and stubble move with the fitted
head meshes; the existing blink, speech and emotion controls remain separate.

The three builds use the new Blender field for shoulders, upper arms, waist,
hips and legs, with the same fit applied to the chosen clothing. The smaller
female and male waists run about 27–30 cm across in Blender; the fuller settings
run about 43–49 cm. Across ten outfit pairs the smallest size change is **about
56%** between lean and fuller. The camera, height and chosen outfit stay
constant on each of the front/profile proof sheets. Body choice also controls
an independent cheek/jaw fullness morph. See [the Blender fitting note](characters/PHYSIQUE-V15.md)
for the isolated sleeve and cinema throw corrections.

The portrait editor uses the same key, fill and exposure settings for both
avatars. The male beard reuses its Blender-baked fibers; the lighting and
roughness changes leave the chin dark and matte instead of whitening it.

`customization-v15.glb` replaces the v14 optional carrier, weighs 228,264 bytes,
and is fetched on demand; the original avatar and wardrobe binaries are
unchanged. Build with `VITE_V15_REVIEW=1 npm run build` and run
`node scripts/review-v15.mjs` to recreate the evaluation images and browser
checks. For the six control rows the script changes one actual editor slider,
compares the two sampled render buffers and preserves the same capture camera.
