# iPhone 13 Apple Simulator, 20-minute V8 gate — 24 Dec 2026

Exact test commit e93c3ca2f81c0559788faba00682396d2a567afd, public CI run 51622945757, Xcode 16.4 / Apple iOS 18.5 ARM64 iPhone 13 Simulator (390×844, native scale 3; not a physical handset). Mira 2 original 1080×1920 / 30 fps clips, 1200.045 seconds, 100 synthetic recognition turns, 31,985 native frame callbacks = 26.653 FPS; UI callbacks 58.141 FPS. Worst measured window 2.847 FPS (20.369 s span), repeated below-target windows. One sourced video element, one lease, zero live video Blob; after end no sources/slots. One actual recorded greeting presented; requested rich reply did not play, so synthetic-turn count alone is not full voiced-dialogue proof.

| Footprint metric | Bytes |
|---|---:|
| Pre-Answer median (7 valid samples) | 70,298,752 |
| Active baseline | 102,821,440 |
| Full absolute peak | 672,367,296 |
| Full peak increase | +602,068,544 |
| Active peak increase | +569,545,856 |
| Active endpoint increase | +36,979,968 |

Full-call sample coverage valid, 1818 samples. At t=199.35 s active, GPU footprint was 597.013 MB vs 47.357 MB at active start, WebContent 48.897 MB vs 28.909 MB. GPU returned to 61.383 MB at the active endpoint; WebContent ended at 51.568 MB. At 301–322 s timeline/frame stall and UI callback gap were observed. These numbers establish the growth is overwhelmingly native GPU process allocation, but do not alone prove cause. The default motion transform is a candidate for isolated measurement.

Server tracker reported two active media paths despite one source/slot. Examination found a single unmatched start of a 2-byte listening probe (no close event), causing the active-path counter to remain nonzero through the rest of the call; this makes the two-path metric suspect, not a basis for claiming playback had two simultaneous sources. Correct request lifecycle bookkeeping, preserve strict gate, verify new result. Native recorded reply also failed to start, with a premature fallback request following the native rich reply fetch. Need bounded readiness correction and serial native release; no release.

Artifact privately SHA-256 verified 8973695d1a3c1bfcc606d92ddfa132c9c5c0f84b0e14c5399fd056f41c1b5ca6. Aggregate figure only; no raw environment metadata or download links. Actual ARM SE and alternate Intel SE jobs were canceled before any execution: no native SE result. Neither 30 MB nor stable 30 FPS gate passed; no PR/merge/Pages.
