# Mira 2: complete Apple native flat diagnostics, 24 Dec 2026

**Both gates failed.** Run 51641110014, head e98509b14b009ed74c994edb94e1e36babc320dc. Apple WKWebView, arm64, Xcode 16.4 / iOS 18.5 simulator profiles, not physical devices. V8 diagnostic fixtures, handheld off; not the production camera configuration or approved voiced media. Linux only built and SHA-bound the fixture; playback and physical-footprint measurement occurred on Apple. The native ZIP digest was independently verified; only anonymized aggregate values and plots are retained here.

| Device | Duration | Video | Presented FPS | Lowest 10 s FPS | Answer-to-result peak increase | Active peak / end increase |
|---|---:|---|---:|---:|---:|---:|
| SE 3 | 1200.073 s | 270 × 480 | 28.472 | 13.567 | +56.009 MB | +60.113 / +27.575 MB |
| iPhone 13 | 1200.005 s | 1080 × 1920 | 27.860 | 13.089 | +252.660 MB | +218.123 / +25.199 MB |

MB = 10^6 bytes. Both cases had 100 synthetic recognition turns, only two recorded starts (greeting and rich response); native video progress reached their durations, but audio delivery was not demonstrated by the probe (zero decoded-byte counter, no audible PCM proof). Not an all-voiced conversation. One video element, one native source slot, one concurrent HTTP media path, zero live Blob URLs, ended all source/slot/path counts at zero. No wrong tier requests. Full-window process audit: SE 1813/1813 and iPhone 13 1829/1829 samples included exactly one GPU, WebContent, Networking and app process; no PID changes within either window. Native peak GPU 68.017/253.372 MB respectively; peak at 124.938/65.336 s coincided with emotion clip switches. Both cases returned exit 6; the final strict check failed. The green-looking individual steps reflect continue-on-error, not a pass.

The earlier non-flat iPhone 13 run 51622945757 showed +602.069 MB and 26.653 FPS. This is a material reduction but not a controlled comparison: the serial player/ledger changes also differ. Transient GPU allocations still dominate, especially near source changes; one logical source does not prove codec surface release. Endpoint growth alone does not meet the peak budget. Next isolate handheld motion using same source-bound fixture, paired on/off measurements on a single Apple host, and inspect transitions versus a bare loop; do not lower iPhone 13 resolution or ship flat mode as a silent workaround.

- [SE graph](iphone-se-full.svg)
- [iPhone 13 graph](iphone13-full.svg)
- [Aggregate metrics](metrics.json)

No release, main merge, or Pages publication follows from these diagnostic results.
