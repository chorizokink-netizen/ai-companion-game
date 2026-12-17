# Rocketbox call emotions

Each row is one mobile sequence: 390 × 844 CSS px, DPR 3 (1170 × 2532 WebP).
Samples step the real expression curve at 0, 400, 800, 1200, 1600 and 2000 ms from the actual call event. The separate wall-clock values in the audit are not used to infer mobile FPS.
Images use the actual in-game Rocketbox render composited over the active call background without interface chrome.
The capture audit records draw times, Piper playback, expression weights and dimensions; the Blender audit verifies the required shape keys on both source rigs.

| Emotion | Mira | Marko |
| --- | --- | --- |
| joy | [01](mira-joy-01.webp) [02](mira-joy-02.webp) [03](mira-joy-03.webp) [04](mira-joy-04.webp) [05](mira-joy-05.webp) [06](mira-joy-06.webp) | [01](marko-joy-01.webp) [02](marko-joy-02.webp) [03](marko-joy-03.webp) [04](marko-joy-04.webp) [05](marko-joy-05.webp) [06](marko-joy-06.webp) |
| empathy | [01](mira-empathy-01.webp) [02](mira-empathy-02.webp) [03](mira-empathy-03.webp) [04](mira-empathy-04.webp) [05](mira-empathy-05.webp) [06](mira-empathy-06.webp) | [01](marko-empathy-01.webp) [02](marko-empathy-02.webp) [03](marko-empathy-03.webp) [04](marko-empathy-04.webp) [05](marko-empathy-05.webp) [06](marko-empathy-06.webp) |
| surprise | [01](mira-surprise-01.webp) [02](mira-surprise-02.webp) [03](mira-surprise-03.webp) [04](mira-surprise-04.webp) [05](mira-surprise-05.webp) [06](mira-surprise-06.webp) | [01](marko-surprise-01.webp) [02](marko-surprise-02.webp) [03](marko-surprise-03.webp) [04](marko-surprise-04.webp) [05](marko-surprise-05.webp) [06](marko-surprise-06.webp) |
| thought | [01](mira-thought-01.webp) [02](mira-thought-02.webp) [03](mira-thought-03.webp) [04](mira-thought-04.webp) [05](mira-thought-05.webp) [06](mira-thought-06.webp) | [01](marko-thought-01.webp) [02](marko-thought-02.webp) [03](marko-thought-03.webp) [04](marko-thought-04.webp) [05](marko-thought-05.webp) [06](marko-thought-06.webp) |

Reproduce with `npm run dev -- --mode review` and `REVIEW_URL=http://localhost:5173/ node scripts/review-call-emotions.mjs`.
