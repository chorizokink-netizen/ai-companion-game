# Direct transition candidate and alternate Apple native diagnostic

## [Faster native switch candidate: run 51510437169](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51510437169)

Branch memory-v8-mira2-native-switch-fast / effec8e9d6bbd3ba9f571ee87b14785a6c433233. Matching AAC prepared before retiring existing video, active native URL calls play immediately while preload remains metadata. Six local unit tests passed (including ordering, failure/abort and one video cleanup); unchanged source resolution, original V8 hashes, and acceptance thresholds. 60s SE +123.96 MB PSS peak/+102.83 MB final, 28.83 actual FPS (28.92 per configured duration). iPhone 13 +0 MB peak/-69.43 MB final, 26.95 actual FPS (26.97 per configured duration), failed 29.5 FPS near-real-time threshold. One recorded reply each. Strict 20-minute matrix skipped on smoke failure; not acceptance.

## [Alternate Apple WebKit: run 51509863797](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51509863797)

macOS-15 public standard runner, desktop Playwright WebKit mobile viewport emulation, NOT a physical iOS device. Memory metric is summed RSS, which may double-count shared pages; not comparable as a release PSS gate. SE job cancelled and logs inaccessible (404); no SE conclusion. iPhone 13 90s controls:

| Condition | Peak RSS Δ MB | Final Δ MB | Actual FPS (elapsed) |
|---|---:|---:|---:|
| Bare loop | +122.68 | -5.47 | 29.67 |
| Preview loop | +16.12 | +5.96 | 29.73 |
| Preview switching | +49.79 | +49.79 | 29.35 |

Switching median gap 98ms, 15 path changes total 1636ms. Exact recorded greeting played to mediaTime 3.1s, rich joy to 4.166666s, two recorded starts. WPE freeze did not reproduce on this alternative environment; neither FPS nor 30 MB 20-minute release test has been passed. No proof of hardware iPhone behavior. No production speech quality approval.

Source diagnostic clips available on [native 30fps branch](https://github.com/chorizokink-netizen/ai-companion-game/tree/9f75f14b4144b9c7435b50648abe7b98c265ff77/status/review/memory-v8-call/mira2/voiced30-derivative). Rejected oral-cavity variant proof is in review branch. Authentic 1080×1920 lip-sync quality not established. Original V8 files untouched, no PR/merge/Pages. 
