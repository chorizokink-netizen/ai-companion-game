# Call wardrobe · mobile review

WebKit iPhone 13 profile, 390×844 CSS px, device DPR 3. Captures are resized to
390×844 for review and come from the production build with the game’s normal
adaptive rendering, original animations, real rooms, and actual GLB swaps.
This is a browser profile, not a physical iPhone test.

- `01-menu.jpg`: controls and all three circular garment previews, below the face.
- `02-hairstyle.jpg`: current hairstyle, with the future section visible but not offering unavailable choices.
- Mira: `mira-tee.jpg`, `mira-sweater.jpg`, `mira-plaid.jpg`.
- Marko: `marko-tee.jpg`, `marko-hoodie.jpg`, `marko-turtleneck.jpg`.

The test opened the panel by touch, used the three-second inactivity setting,
swapped/restored all tops without replacing the canvas or re-fetching the
base avatar, then verified separate preferences after reload and companion
switch. See [capture.json](capture.json). Browser polling makes the observed
hide timestamps coarse; the app timeout is 3000 ms.
