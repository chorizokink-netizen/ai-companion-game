# Call wardrobe · in-game review

Tap the call surface and open **Outfit** in the call controls. The default T-shirt stays available. A selected top downloads only when needed and binds to the same live avatar without reloading it; choosing the T-shirt restores the original top. The choice is saved on the device separately for Mira and Marko. Trousers, face, neck, hands and hair stay in place.

| Avatar and top | Separate GLB | Front | Wave |
| --- | ---: | --- | --- |
| Mira · T-shirt | Built in | [Front](mira-tee-front.jpg) | [Wave](mira-tee-wave.jpg) |
| Mira · sage sweater | [273,920 B](../../../public/avatars/mira-top-sweater.glb) | [Front](mira-sweater-front.jpg) | [Wave](mira-sweater-wave.jpg) |
| Mira · plaid home shirt | [351,528 B](../../../public/avatars/mira-top-plaid.glb) | [Front](mira-plaid-front.jpg) | [Wave](mira-plaid-wave.jpg) |
| Marko · T-shirt | Built in | [Front](marko-tee-front.jpg) | [Wave](marko-tee-wave.jpg) |
| Marko · fjord hoodie | [204,356 B](../../../public/avatars/marko-top-hoodie.glb) | [Front](marko-hoodie-front.jpg) | [Wave](marko-hoodie-wave.jpg) |
| Marko · oatmeal turtleneck | [173,420 B](../../../public/avatars/marko-top-turtleneck.glb) | [Front](marko-turtleneck-front.jpg) | [Wave](marko-turtleneck-wave.jpg) |

The twelve main pictures use the real call renderer, production avatar GLBs and each character’s daylight room. They were rendered at 390×844, DPR 3, then saved as 390×844 JPEGs. The wave stills use TalkingHead’s existing wave and reframe only the review camera where needed to fit the raised hand. The four [shrug fit checks](fit/) use the same live shrug template to inspect necklines, underarms and wrists. No body penetration was visible in the reviewed poses.

Both casts changed tops and returned to their T-shirt on the same live rig, with no new base-avatar request. The built app also exercised versioned outfit requests and restoring the tee on the original canvas. All four separate GLBs retain the 67-joint rig IDs and are below 400,000 bytes.

[Capture evidence](capture.json) · [GLB audit](model-check.json) · [Blender source](../../../assets-src/talkinghead/outfits/README.md)
