# MSE exact frame grid on alternate Intel iOS simulator — FAIL / 25 Dec

Pinned commit `5db7372fa34bd2f46a056f3a8b9e3ed09e4dc06b`; GitHub Actions run 51761573573; exact ZIP SHA-256 verified. Apple iOS 26.4.1 **x86_64 simulator**, not physical/ARM handset. Same face and audio packets; prior offline exact grid proof remains valid.

| Profile | Native playback | Observed full peak (incomplete) | Presented FPS |
|---|---|---:|---:|
| SE 270×480 | App launched, WKWebView navigation timed out before incoming/answer | N/A | N/A |
| iPhone 13 1080×1920 | Completed 99.577 s active preflight, 6 synthetic turns | +39.469 MB; active +20.431 MB / end +15.299 MB | 15.827; worst 10s 11.970 |

- Corrected exact PTS grid now produced 14 genuine native ended boundaries and 14 complete buffer removals; one video/lease/network path, no video Blob, final zero. This demonstrates serial MSE completion on this host, not stable cadence: 14/14 leases failed unique frame count, 1576 actual distinct progress callbacks (not duplicate UI frames). Two speech starts, no independent audible PCM or true full conversation proof.
- Physical footprint coverage invalid due two >3 s sample gaps; observed peak lower bound already exceeds 30 MB. No SE memory/frames: app launched but no native incoming/answer; server received initial HTML request then frame-load interruption. Do not equate x86 simulator FPS with ARM iPhone performance. Neither release gate passed.
- Prior ARM grid job canceled before execution; alternate native ARM iOS26 preflight with the same exact grid and a bounded 180s initial navigation request is justified by 14 completed serial boundaries on Intel, not a claim that the memory/cadence problem is solved. No production PR/merge/Pages.

[Memory graph with gaps](memory.svg) · [distinct-frame FPS windows](fps.svg) · [aggregate results](summary.json); active simulator screenshot visually inspected at original 1170×2532. Screenshot hash receipt only; existing earlier published simulator screenshots remain available.
