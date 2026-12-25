# INAL — PR #151: SE memory / 432p phone path (HOLD)

25 Dec 2026. Starting branch `ba033c166a2333d5091b450e6d3227b7d6f6955e`, Mira 2 remains active. No candidate master, activation, merge or Pages promotion. No modified original clip, audio, portrait, expression, existing heroine or Pavel's memory files.

## Measured controls

Fresh desktop Chromium 140.0.7339.186 processes with iPhone SE or iPhone 13 profiles, exact signed six 24 FPS H.264 review clips, the existing independent signed AAC. No physical phone, Safari, full master or full game-call claim. Cold empty-media baseline, process-tree Linux PSS sampled every 250 ms, CDP Runtime.getHeapUsage (V8 used heap/backing storage) and DOM counters. No forced GC, no warmed/redefined baseline. Screenshots after the timed interval: listening shot, not evidence of dialogue.

| Control | Peak growth (decimal MB) | Result | Presented FPS |
|---|---:|---|---:|
| SE 540 poster only, previous loader | 7.24 | diagnostic | — |
| SE 540 one clip | 36.05 | FAIL | 23.88 |
| SE 540 repeat same clip 6 times | 52.18 | FAIL | 23.88 |
| SE 432 one clip, new loader | 26.72 | one-clip diagnostic PASS | 23.80 |
| SE 432 all 6 clips twice, new loader | 59.21 | **FAIL ≤30** | 24.04 |
| SE 432 low-ref/B-frame-free AVC, 12 clips | 68.92 | rejected experiment | 24.04 |
| SE 432 replace DOM video element sequentially, 12 clips | 64.41 | rejected experiment | 23.96 |
| SE 432 signed AAC + one speech clip (Web Audio) | 40.22 | FAIL | 24.12 |
| SE 432 signed AAC + one speech clip (native Audio element control) | 39.24 | FAIL; not adopted | 23.96 |
| iPhone 13 540 signed AAC + one speech clip | 47.81 | FAIL FPS ≥30 | 24.04 |

The previous matched 12-clip 540p native run was +61.70 MB, so the 432p trial improves it to +59.21 MB but is not an acceptance pass. Single-clip reduction: +36.05 to +26.72 MB; 12/12 decoded plays and 12/12 created URL revocations; zero retained video src, object URLs or attached poster src after cleanup; no canvas, no preload. One signed AAC is 22,210 encoded bytes / 550,364 decoded PCM bytes; Audio element trial did not solve the limit.

At the 432p 12-clip peak, renderer role PSS grew +58.64 MB while maximum V8 JS used heap grew only +1.30 MB and max backing storage +1.05 MB. The earlier 540 repeated test showed renderer +47.41 MB and heap +1.32 MB; posterior-only +7.24 MB process-tree growth. Zero expression requests. The candidate's 16 expression JPEGs are static review controls, not eagerly decoded runtime inputs. This implicates native renderer/media/compositor/allocator residency rather than a 30 MB JavaScript heap or unrevoked URLs. PSS and heap counters cannot distinguish exact native allocation ownership or establish a leak; repeat/dispose controls and native allocation tracing are needed after real media arrive. Do not force GC or prewarm the acceptance baseline.

## Code

- Validated candidate only: explicit signed 432×768 variant for iPhone SE/unknown screens; 540×960 on capable iPhones; never fall back to 720p. Precise container dimensions and post-decode dimensions are checked before exposing video, with unchanged sample/track and hash validation.
- Release previous decoder, source, Blob URL and callbacks; use original fetched Blob after SHA verification instead of a second full encoded copy. Clear actual poster src when showing video and on reset; dormant chooser images released during call. Candidate photo archive presents text buttons and at most one viewed/peek image, clears detached image src; no candidate selfie capture canvas. Static expressions are not preloaded.
- Manifest/AAC fetches directly verify signed bytes without persistent candidate CacheStorage, AAC avoids extra Response/ArrayBuffer copy; existing Web Audio per-utterance source cancellation/buffer release kept. No changes to legacy media or voice catalog.
- Stager and audit recognize explicit 432 phone derivative; legacy path unchanged. 68/68 targeted preview/player/pack tests passed. Full CI pending on pushed branch. Native 432 controls are downsampled review input, not a certified release master; no FPS invented.

## Release hold and Leonid handoff

The actual six review clips are 24 FPS. As of this review, `status/LEONID_30FPS.md` does not exist in the starting branch. The strict PR #147 native 1080p intake is unchanged, and `master/manifest.json` is missing. It requires 25 FPS master frames with 40 ms timing; the existing stager preserves master cadence. A true signed 30 FPS phone source/derivative must be independently bound to the exact master/media and QA before using it, not produced by duplicating 24 or 25 FPS frames. On Leonid's delivery, verify actual frame timestamps/distinct content, signed audio synchronization and complete master evidence; test real 432p and 540p render path against original cold baseline. Do not activate/merge/deploy until all required gates pass.

## Reproduce

See [summary](review/inal-se-profile/summary.json), compressed raw receipts and screenshot files in [review directory](review/inal-se-profile/). Run from repo root with Playwright, Chrome shell and ffmpeg available. Previous-code controls use checkout ba033c1 and copy this profile harness to the same relative path, then run `profile.mjs "iPhone SE" after /tmp/receipt poster|one|repeat 540`. New code: `python status/review/inal-se-profile/derive-review-432.py`; then `node status/review/inal-se-profile/profile.mjs "iPhone SE" after /tmp/receipt all 432`. Set PLAYWRIGHT_MODULE and CHROME_SHELL to test installation; audio control `audio 432`; variant experiments `all 432 replace`, `audio 432 element-audio`; use --lowref and REVIEW_432_MANIFEST for low-reference diagnostic. Derived source hashes are in phone-432.json, measured outputs per receipt; no duplicate derivative binaries committed.
