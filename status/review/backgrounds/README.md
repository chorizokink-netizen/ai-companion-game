# Call backgrounds · deeper portrait DOF and lamp-only night

Mira’s rooms were re-rendered with a larger **f/1.8 physical entrance pupil** at the same face distance and field of view. The room drops out of focus like the accepted Marko portrait; the face is still rendered live and stays sharp. Both Mira versions retain enough silhouette for the lamp, bookcase, and chair to read. A shelf-edge check on the native day assets measured roughly 2.4 → 14.0 CSS pixels from 20% to 80% luminance through comparable edges.

Marko’s accepted day assets are byte-for-byte unchanged. At night the room’s **only interior light is the bulb in the desk lamp**, with its actual Cycles spill and bounce. The deep navy exterior remains visible to the camera but no longer lights the room. The avatar’s dark, warm night profile follows that practical in [lighting.json](../../../public/backgrounds/lighting.json).

| Room | 390×844 WebP | 1170×2532 WebP | Game view, 390×844 · DPR 3 |
| --- | ---: | ---: | --- |
| Mira · day | [22,320 B](../../../public/backgrounds/mira-day-v3.webp) | [55,208 B](../../../public/backgrounds/mira-day-v3%403x.webp) | [Portrait](mira-day.jpg) · [Close-up](mira-day-close-up.jpg) |
| Mira · evening | [16,994 B](../../../public/backgrounds/mira-evening-v3.webp) | [51,880 B](../../../public/backgrounds/mira-evening-v3%403x.webp) | [Portrait](mira-evening.jpg) · [Close-up](mira-evening-close-up.jpg) |
| Marko · day | [10,440 B](../../../public/backgrounds/marko-day.webp) | [51,436 B](../../../public/backgrounds/marko-day%403x.webp) | [Portrait](marko-day.jpg) · [Close-up](marko-day-close-up.jpg) |
| Marko · evening | [8,654 B](../../../public/backgrounds/marko-evening-v3.webp) | [35,580 B](../../../public/backgrounds/marko-evening-v3%403x.webp) | [Portrait](marko-evening.jpg) · [Close-up](marko-evening-close-up.jpg) |

The live build changes both the revised filenames and content-hash URLs. An actual service-worker upgrade test filled the previous PWA cache with all six old room files, activated the new release, and proved that none migrated. A real Mira call requested the new DPR-3 URL, and all six new responses matched their build hashes online and after disconnecting. No changes were made to the active-call update boundary. The eight captures use the same production avatar GLBs and live shader as the game; the close-ups bring the review camera nearer without changing gameplay.

[Review and warm-cache evidence](capture.json) · [Rebuild the scenes](../../../assets-src/call-backgrounds/README.md)
