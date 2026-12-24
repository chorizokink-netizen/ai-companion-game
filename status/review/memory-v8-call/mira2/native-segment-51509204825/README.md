# Native source generation isolation, Linux WPE — [run 51509204825](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51509204825)

Matched 30fps 1080×1920 diagnostic derivatives, one active native video with metadata preload, release on change. Distinct browsers on same runner per profile, 90 seconds each. No browser JS frame decoder, no blob or concurrent video paths.

| Profile / condition | Peak PSS Δ MB | Final Δ MB | Actual presented FPS (elapsed) |
|---|---:|---:|---:|
| SE bare loop | 44.47 | 43.57 | 30.03 |
| SE preview loop | 81.47 | 65.74 | 30.04 |
| SE switches | 109.35 | 99.95 | 28.94 |
| 13 bare loop | 30.07 | -9.85 | 30.04 |
| 13 preview loop | 23.94 | -21.36 | 30.02 |
| 13 switches | 0.00 | -43.73 | 27.49 |

SE switching median gap 180ms; 17 path changes total 3292ms. 13 switching median gap 226ms; 13 changes total 7786ms, one 5129ms gap after the rich reply froze (native currentTime 0.238268924 at t=4.53, 5.64, 6.75, 7.86 seconds while recorded audio reported playing; only 0.266666s of 4.2s video observed). Native single-clip loop already exceeds 30 MB on SE, so simultaneous clip loading is neither observed nor necessary for high PSS. Exact native allocator and physical iOS behavior are not proven. The stationary 13 video can present at 30 FPS; source transitions/stall reduce whole-call presentation. Quality counters in the Linux receipt were unexpanded browser objects; do not infer dropped count from {}. All receipts, samples/segment CSVs and graphs retained; WebP viewport copies preserve dimensions; original PNG in CI artifacts. Diagnostic success is **not** release acceptance.
