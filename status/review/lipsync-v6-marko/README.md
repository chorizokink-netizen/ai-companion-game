# Marko V8 — release fixture handoff

The nine fixture pairs cover Marko 1, 2 and 3. Each gets the existing day greeting, night greeting and the response to “Розкажи жарт”. The V8 frames were authored on a 1080 × 1920 canvas at 25 fps using the [accepted V8 portrait files](https://github.com/chorizokink-netizen/ai-companion-game/tree/05a7a46ed4b9e79921d8cbfa11d5a21347fae2f2/status/review/neural-v8-bases), with no video upscale or skin smoothing. The mouth cavity is the only additional photographed-looking texture, generated from the matching fictional reference; the original skin and stubble surround the rig. The night greeting uses the accepted V8 night lighting field.

The speech is the unchanged AAC recording from the legacy pack, not a rerecording; all AAC packet payloads match the previously published takes. Articulation uses the project’s [phoneme timing audit](https://github.com/chorizokink-netizen/ai-companion-game/blob/d068fe1694beb17acf2d90d9292a99b54e26e944/status/review/lipsync-audit/phone-times.json) rather than volume-only flapping. The contact sheets compare actual decoded clips at matching times, using native-scale pixels from the two exports. They are editorial evidence, not a browser or iPhone playback test.

| Portrait | Day greeting | Night greeting | Joke reply |
|---|---|---|---|
| Marko 1 | [Close-ups](marko-1-intro-day-mouth.webp) | [Close-ups](marko-1-intro-night-mouth.webp) | [Close-ups](marko-1-rich-marko-joke-01-mouth.webp) |
| Marko 2 | [Close-ups](marko-2-intro-day-mouth.webp) | [Close-ups](marko-2-intro-night-mouth.webp) | [Close-ups](marko-2-rich-marko-joke-01-mouth.webp) |
| Marko 3 | [Close-ups](marko-3-intro-day-mouth.webp) | [Close-ups](marko-3-intro-night-mouth.webp) | [Close-ups](marko-3-rich-marko-joke-01-mouth.webp) |

## Integration

Under `assets-src/neural-video/v8-speech/`, each fixture has a video-only H.264 MP4, a separate AAC M4A, and a matching manifest record with dimensions, provenance, and SHA-256 hashes. When combining with Inal’s work, combine the portrait keys from the two manifests; do not overwrite either set. The production guard and workflow are unchanged. Marko-only local staging is not a green release: the normal production path still requires the separate Mira fixtures. The remaining 50 lines per Marko are not included in this fixture phase.

[Verification](verification.json) records format, timing, packet checks, and authored aperture diagnostics. Rights: [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/) for the approved fictional characters and matching mouth texture; [Piper voice documentation](../../../public/voice/README.md) for Ukrainian Mykyta audio (project-pinned model, MIT collection / CC0 dataset). The [Apache-2.0 MediaPipe landmark model](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) estimates geometry offline and is not distributed with the clips.

## Marko 1 texture and articulation revision

All three Marko 1 takes now keep the original V8 skin outside a feathered lip deformation, with non-ringing interpolation and no sharpening. The joke sheet uses exactly the same decoded frames and pixel crop for before and after, without rescaling: /a/ (IPA /ɑ/), /i/, /m/ and /s/ (IPA /s̪/). The upper incisors keep their own shape and color, with shadow under the lip and a separate, progressively revealed tongue. See the [100% chin comparison](marko-1-chin-v8-100pct.webp) and [frame and texture measurements](marko-1-texture-qa.json). The original audio, cut length, manifest schema and release checks are unchanged.
