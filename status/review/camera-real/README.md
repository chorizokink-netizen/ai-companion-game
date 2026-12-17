# Front phone-camera call review

| Companion | Previous framing | Front camera | Joy on Ukrainian Piper |
| --- | --- | --- | --- |
| Mira, daylight | [Before](mira-before.webp) | [After](mira-after.webp) | [Joy](mira-joy.webp) |
| Marko, evening | [Before](marko-before.webp) | [After](marko-after.webp) | [Joy](marko-joy.webp) |

Native call viewport: **390 × 844 CSS px, DPR 3** (1170 × 2532 pixels). Paired pictures use the same scene, outfit and local hour; the controls and captions are hidden for review.
This is the actual game render, not image generation. The “before” pairs disable only the new optics in the review build; there is no production switch.

The diagonal lens angle is **73°**. Close-focus perspective is achieved by moving the draw camera closer, not by stretching the picture. Barrel correction runs in the existing vertex shaders. The existing optically blurred rooms retain their depth and light sources; the in-game key, eye catchlight and rim use the same room profile. Subtle metered exposure, white-balance drift and stronger dark-scene gain approximate a phone sensor. A tiny static tile adds fine noise and faint codec-like blocks without an extra WebGL pass. Reduced Motion suppresses hand motion.

The joy hold is 1.4 seconds after its 320 ms rise, with a soft return. Correction lifts the corners of the native smile lobe without changing the shipped avatars or voice assets. Cheeks and eyelids move separately; the face channels stay within 60%. The capture audit records the active Piper path, mouth weights and actual rendered frame, and includes the emulated iPhone 13 FPS samples at the same backing ratio. These are not measurements from a physical iPhone.

Reproduce with Vite `--mode review` and `scripts/review-call-phone-camera.mjs`.

The paired iPhone 13 profile run measured median visible draws of **58.6 → 60.0 FPS** for Mira and **60.0 → 60.0 FPS** for Marko (three 1.4-second windows each, backing DPR 1). The separate gallery frames are captured at DPR 3, not used as a runtime benchmark.
