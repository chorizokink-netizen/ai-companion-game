# Mira room plates — before / after

The four pairs of comparison sheets show the exact old and new WebP assets
(the 390×844 presentation is scaled from their 1170×2532 native room masters);
the corresponding detail sheets are equal-sized, unscaled 585×585 crops.
The framing changed deliberately, so these crops are not a same-feature
sharpness benchmark. They do not include an avatar or claim to be gameplay
screenshots. See the separate camera captures for the live call.

All four rooms/presets were regenerated in Blender 4.3.2 at 1170×2532,
32 Cycles samples, f/22 instead of f/1.8, mild bilateral cleanup; visual review
shows no ceiling or lamp in the static plates, wall art, book spines, leaves,
tile grout, cabinet handles and cup handles are visible. The same room models
and day/evening light sources were used. No portrait geometry, face textures,
dialogue memory, or recorded videos were edited. Mobile plates use Lanczos
downsampling to 390×844. The audit JSON contains exact sizes and SHA-256s.

The dynamic room cache uses 46%/58% of CSS resolution (compact/standard),
0.55 texel filter radius and the same cached redraw cadence. Runtime's CSS
defocus for Mira is limited to 0.45–1.3 CSS px. The geometry/render-target
and distribution size tests are in call-handheld-render.test.js and
call-backdrop.test.js.
