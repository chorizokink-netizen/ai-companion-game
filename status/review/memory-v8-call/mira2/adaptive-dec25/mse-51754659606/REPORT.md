# MSE monotonic timestamp diagnostic — 25 Dec / FAIL

Exact revision `846facffa187a8ff46600858426fe19feb356bba`, Apple iOS 18.5 Simulator arm64 (not a physical iPhone), run 51754659606. Original result ZIP SHA-256 verified against GitHub artifact metadata; only curated measurements are included.

| Profile | Result | Observed full-call peak | FPS |
|---|---|---:|---:|
| iPhone SE 270×480 | App install timed out at 60 s; no playback result | N/A | N/A |
| iPhone 13 1080×1920 | Ended timeout after 43.927 s from answer; no complete 90 s gate | +57.148 MB (partial, lower bound); active +7.307 MB | N/A |

- Three native ended / release boundaries observed: 90/94 greeting frames, 258/264 listening frames, 121/126 rich-response frames. Fourth listening lease reached buffered end at 24.976 s media time, only 261/264 unique frames, readyState 2, no native ended for ~14 s. One active media path, final zero; no verified independent output PCM. This is not a full conversation or release acceptance.
- Persistent monotonic MSE improved serial progress compared with reset-to-zero MSE, but still fails the end, presentation, complete coverage and memory gates. No PR or Pages.
- Concrete remux cause requiring a focused follow-up: synthetic AAC silence introduced a 1024-sample priming offset (~21.333 ms), causing video PTS after first frame to shift off the 30fps grid. Original speech packet grid was already exact. A source-bound correction can shift only synthetic silence and verify every video PTS/hash/duration, with exact integer-frame timeline and unchanged speech bytes. SE app install timeout will be extended, not treated as a decoder failure.

[Partial memory graph](memory.svg) · [aggregate numbers](summary.json) · [active screenshot](active.webp) · [failure screenshot](failure.webp). Screenshots preserve exact 1170×2532 dimensions and original app-only framing; [hash receipts](screenshots.json).

Follow-up offline verification against the exact prior fixture archive SHA-256 `875006d63e4f4cf64dc9ccd786bcbe093f2d59a2286317e134afab7858b30b0e`: all 16 source SHA values and encoded video packet SHA values remain identical, all six original recorded AAC streams' packet SHA values remain identical; every video packet is now on exact 1/30 s PTS/duration grid, total frame count unchanged and media end is within 1 ms of exact video duration. New 90-second Apple preflight is required; this offline proof is not a runtime pass.
