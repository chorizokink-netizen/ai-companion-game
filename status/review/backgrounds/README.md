# Call backgrounds · Mira and Marko

The two rooms were modeled and rendered in **Blender Cycles**. Each WebP is one of two resolutions of the same view, with depth of field focused in front of the room at the subject. The room shadows are baked in; the live avatar has soft front light and a matched corner light. In the evening this is a warm left-back rim; in daylight the cool rim follows the window side.

| Room | 390×844 WebP | 1170×2532 WebP | In-game, 390×844 · DPR 3 |
| --- | ---: | ---: | --- |
| Mira · day | [17,952 B](../../../public/backgrounds/mira-day.webp) | [208,140 B](../../../public/backgrounds/mira-day%403x.webp) | [Mira day](mira-day.jpg) |
| Mira · evening | [19,762 B](../../../public/backgrounds/mira-evening.webp) | [223,566 B](../../../public/backgrounds/mira-evening%403x.webp) | [Mira evening](mira-evening.jpg) |
| Marko · day | [19,896 B](../../../public/backgrounds/marko-day.webp) | [123,294 B](../../../public/backgrounds/marko-day%403x.webp) | [Marko day](marko-day.jpg) |
| Marko · twilight | [20,492 B](../../../public/backgrounds/marko-evening.webp) | [129,802 B](../../../public/backgrounds/marko-evening%403x.webp) | [Marko evening](marko-evening.jpg) |

The game chooses day from 07:00 to 17:59 in the device’s local time, otherwise evening. It selects only the current character, time and image size on call entry and keeps that look for the whole call. The responsive files are versioned for on-demand PWA caching, not added to the initial download. Existing avatar models, camera controls and call timing are unchanged.

The four stills show the real first game draw using the production avatar meshes and live shading, with the control overlay hidden for inspection. Each used a 390×844 mobile viewport with a 1170×2532 backing buffer; the portrait face band was drawn at 3× and the original lower band at 1×. [Capture evidence](capture.json) records the exact requested WebP, local hour and dimensions. [Editable Blender sources and repro](../../../assets-src/call-backgrounds/README.md).
