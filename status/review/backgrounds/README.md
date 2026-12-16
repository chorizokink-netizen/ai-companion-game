# Call backgrounds · f/1.8 update

The four rooms render with the **Cycles camera at f/1.8**, focused at the avatar plane. The live face stays sharp; the shelves, lamps, guitar and window sit behind the focal plane and remain recognizable. The backdrops have real optical blur, not a CSS filter. The day presets let cool window light dominate; evening lowers the room exposure and restores a warm practical lamp. Marko’s window goes deep blue after dark.

| Room | 390×844 WebP | 1170×2532 WebP | In game, 390×844 · DPR 3 |
| --- | ---: | ---: | --- |
| Mira · day | [22,136 B](../../../public/backgrounds/mira-day.webp) | [55,250 B](../../../public/backgrounds/mira-day%403x.webp) | [Portrait](mira-day.jpg) · [Close-up](mira-day-close-up.jpg) |
| Mira · evening | [18,242 B](../../../public/backgrounds/mira-evening.webp) | [56,522 B](../../../public/backgrounds/mira-evening%403x.webp) | [Portrait](mira-evening.jpg) · [Close-up](mira-evening-close-up.jpg) |
| Marko · day | [10,440 B](../../../public/backgrounds/marko-day.webp) | [51,436 B](../../../public/backgrounds/marko-day%403x.webp) | [Portrait](marko-day.jpg) · [Close-up](marko-day-close-up.jpg) |
| Marko · twilight | [10,372 B](../../../public/backgrounds/marko-evening.webp) | [45,012 B](../../../public/backgrounds/marko-evening%403x.webp) | [Portrait](marko-evening.jpg) · [Close-up](marko-evening-close-up.jpg) |

The room ID also selects its own profile in [lighting.json](../../../public/backgrounds/lighting.json). The file controls front, ambient and rim lighting plus exposure. Light direction is in camera coordinates: +X right, +Y up, +Z toward the viewer. Marko’s day profile adds a more neutral front fill and cooler window-side rim. The game embeds the authored JSON at build time to avoid a call-start fetch.

The app selects day from 07:00 to 17:59 in the device’s local time, otherwise evening. It selects only the current character, time and responsive size at call entry. Neither the avatar geometry nor the startup transition was changed.

The eight stills are from the game with the production avatar meshes and live shading. The close-ups move the review camera to 70% of the original distance without altering the shipped call camera. The CSS viewport was 390×844; WebGL-backed captures were 1170×2532 with the app’s usual 1× lower band and a 3× face band. See [capture evidence](capture.json) and [the Blender source and rebuild instructions](../../../assets-src/call-backgrounds/README.md).
