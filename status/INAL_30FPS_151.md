# Independent acceptance check №151 — nine RIFE review clips

Owner requested the 9 delivered 540×960 RIFE clips from `8fdf36f1eb29f860223bc9c125682203d988a7a5` be tested against iPhone 13 30 FPS and SE +30,000,000 bytes. This check is isolated Chromium 140.0.7339.186 emulation with a cold baseline before any decoded or loaded media, not physical hardware, the complete call, or a WebKit master acceptance. Production remains Mira 2 (`main` e542509).

## Independent file audit

The latest 9-file inventory is `status/review/heroine-006/30fps/phone-media.json`. Every MP4 and poster hash/size matched. FFmpeg decoded 9×151 frames (1,359) with distinct raster hashes within each 540p clip; ffprobe confirmed silent H.264, 540×960, PTS steps 1/30, CFR and no AAC track. MP4 total 5,237,753 B; 9 posters 726,513 B; combined 5,964,266 B. The delivery is expressly the owner's acknowledged RIFE 24→30 interpolation (31 source-grid positions, 120 synthesized per clip), **not native 30 FPS capture**. The unchanged separate AAC is 3.120 s while speak video is 5.033 s, a 1.913 s duration difference, not verified lip-sync. Original dialogue and expressions remained unchanged. The earlier 24 FPS receipts are historical and not reused as new evidence.

## Measured playback (two cold-start sequential passes of all nine clips)

| Chromium profile | Tier | Actual presented/unique-time median FPS | Frames total / dropped | Peak PSS / growth | Gate |
|---|---|---:|---:|---:|---|
| iPhone 13 | 540×960 | 29.901 / 29.901 (29.900–30.102 range) | 2,718 / 0 | 282.922 / +103.150 MB | near 30; exact median threshold 30 not met |
| iPhone SE | 432×768 | 30.102 / 30.102 | 2,718 / 1 | 258.173 / +77.562 MB | FAIL +30 MB |
| SE one speak clip + existing signed AAC | 432×768 | 30.001 / 30.001 | 151 / 0 | 219.617 / +39.641 MB | FAIL +30 MB |

Decimal MB, not MiB. The SE first silent 432 clip is +27.633 MB but the full 18-play sequence is +77.562 MB. At the peak, renderer PSS +75.972 MB while JS used heap +1.182 MB and ArrayBuffer backing +2.351 MB. Last sample after cleanup +63.591 MB. Both runs had max one attached video, no canvas or preload, zero expression requests, zero visible poster during video, 18/18 URL revocations; the decoded audio buffer was ~0.550 MB, released at end. This is native-process/renderer retention, not proof of JS leak; do not infer physical phone memory or 10-minute stability. No 30 FPS source is added to active selection.

## Additional memory trial (retained checksum-buffer improvement)

The production stager already prepares a small 360×640 WebP poster. The additional trial uses that size and explicitly shrinks the temporary checksum ArrayBuffer once the immutable Blob passes all existing size/hash/AVC checks (`ArrayBuffer.transfer(0)` where supported; older browsers keep prior behavior). No validation weakened, no new preload, canvas, image cache, or decoder. The two changes were measured together, so the entire gain cannot be attributed to either change alone.

| SE repeat | Peak growth | Median distinct FPS | Frames total / dropped |
|---|---:|---:|---:|
| 18 clips | **+55.597 MB** (from +77.562) | 30.001 | 2,718 / 1 |
| 1 speak with signed AAC | **+39.259 MB** (from +39.641) | 29.901 | 151 / 0 |
| iPhone 13 540p, same 18 clips | **+79.597 MB** (from +103.150) | **30.001** | **2,718 / 0** |

The final iPhone 13 trial passed the measured median 30 FPS threshold (29.901–30.204 range, 0 drops/2,718), but this is RIFE review playback, not native source generation or the full call. [iPhone 13 retest screenshot](review/inal-30fps/iphone13-experiment.jpg), [raw](review/inal-30fps/iphone13-experiment.json.gz). The full SE trial saved 21.965 MB; peak renderer +54.040 MB, JS heap +1.189 MB and backing storage +0.002730 MB rather than +2.351 MB. It remains FAIL at +30 MB, including the single-AAC control; no proven leak is claimed. [SE retest screenshot](review/inal-30fps/se-experiment.jpg), [full raw](review/inal-30fps/se-experiment.json.gz), [AAC raw](review/inal-30fps/se-experiment-audio.json.gz). `REVIEW_POSTER_MANIFEST=status/review/inal-30fps/poster-360.json` selects the exact 360 poster generated via FFmpeg from the 432 listening control. On supported browsers the temporary checksum copy is detached on success and reject; its original Blob is tested byte-for-byte unchanged.

## Reproduction and limits

`derive-review-432.py --manifest status/review/heroine-006/30fps/phone-media.json --out-dir status/review/inal-se-profile/review-432-30fps --receipt status/review/inal-30fps/phone-432.json` preserves input frame count and rate (no additional frame-rate conversion); the exact tested derivative files and hashes are archived separately, not packaged at startup. Independent decode audited 1,359 SE raster frames: 1,357 per-clip unique hashes, two adjacent identical rasters in empathy after downscale/H.264 re-encoding; all presentation timestamps retained. This is not a unique-frame certificate for those two frames. [Exact derivative audit](review/inal-30fps/432-decoded-audit.json). `REVIEW_MEDIA_MANIFEST`, `REVIEW_432_MANIFEST` select the new inventory without editing historical manifests. SHA-256 validates all clips, posters and unchanged historical expressions/AAC before loading. Run the existing `profile.mjs` parameters `iPhone 13 after <output> all 540` and `iPhone SE after <output> all 432`, plus `audio 432` (with env variables above; `CHROME_SHELL` and `PLAYWRIGHT_MODULE` point at the local Chromium/Playwright). Screenshots captured outside measurement interval. [iPhone13](review/inal-30fps/iphone13.jpg), [SE](review/inal-30fps/se.jpg), [iPhone13 raw](review/inal-30fps/iphone13.json.gz), [SE raw](review/inal-30fps/se.json.gz), [SE AAC raw](review/inal-30fps/se-audio.json.gz).

Local focused suite **77/77** passed, including digest-input detachment on success/reject and unchanged immutable original Blob. Exact original delivery CI 51787264582 was green; this evidence commit gets its own fresh CI.

Strict #147 validator on `assets-src/heroine-candidates/heroine-006/master/manifest.json` + `master/qa.json` returned FAIL (manifest absent from exact git tree), so no production activation or merge even if nominal FPS is near target. No new signed 1080p master, 53 matched audiovisual lines or independent master QA supplied. Mira 2 remains active and source is not deleted.
