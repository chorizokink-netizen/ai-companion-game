# Call wardrobe · mobile review

WebKit iPhone 13 profile, 390×844 CSS px, device DPR 3. Captures are saved at
390×844 and come from the production build with the game’s normal adaptive
rendering, original animations, real rooms, and actual GLB swaps.
This is a browser profile, not a physical iPhone test.

- `01-menu.jpg`: controls and all three circular garment previews, below the face.
- `02-hairstyle.jpg` and `03-marko-hairstyle.jpg`: the same menu with real hair previews.
- Mira: `mira-tee.jpg`, `mira-sweater.jpg`, `mira-plaid.jpg`.
- Marko: `marko-tee.jpg`, `marko-hoodie.jpg`, `marko-turtleneck.jpg`.
- `mira-hair-and-outfit.jpg` and `marko-hair-and-outfit.jpg`: the two appearance choices applied together.

The test opened the panel by touch, checked the three-second inactivity setting,
swapped/restored tops and grooms without replacing the canvas or re-fetching the
base avatar, then verified separate preferences after reload and companion
switch. See [capture.json](capture.json). Browser polling makes the observed
hide timestamps coarse; the app timeout is 3000 ms. Close-ups and orbit/fit
review are in [hair](../hair/).

## Saved appearance at startup

The outfit and hairstyle are saved separately for each companion. On reopening
or switching, four matched combinations have their own 390×844 WebP stills:

- Mira: [plaid + low ponytail](mira-plaid-low-ponytail.jpg) and
  [sweater + shoulder-length waves](mira-sweater-shoulder-waves.jpg).
- Marko: [turtleneck + side sweep](marko-turtleneck-side-sweep.jpg) and
  [hoodie + brushed back](marko-hoodie-brushed-back.jpg).

The entry shell and React use the same selected still. Other combinations use
the base portrait; the canvas draws the saved appearance before a 240 ms
crossfade on normal loads. Reduced-motion mode skips the animation. An
unavailable matched image falls back to the base portrait.
