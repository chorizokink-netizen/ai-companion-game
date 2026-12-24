# Matched Apple native handheld-motion comparison — 24 Dec 2026

Run 51650815618, head 08ae0d3695bf038be0b378958ae5f27609dfe1a5, Apple arm64 iOS 18.5 iPhone 13 simulator, same SHA-bound 1080 × 1920 clip fixture and synthetic scenario, fresh case for each mode on the same host. Neither is production acceptance.

| Mode | Elapsed | Mean FPS / lowest 10s | Full answer-to-result peak increase | GPU peak | Active peak/end increase |
|---|---:|---:|---:|---:|---:|
| Handheld on | 420.070s | 25.708 / 9.658 | +1082.034 MB | 1077.331 MB | +1049.028 / +274.665 MB |
| Handheld off | 420.085s | 25.012 / 0.000 | +215.010 MB | 213.820 MB | unavailable |

MB = 10^6 bytes. Verified archive digest in metrics.json. Both had 35 synthetic turns and two recorded starts, no proof of actual PCM playout, one active path/source/slot and zero Blob URLs, ended empty. All 600 and 609 Answer-to-result samples plus 8 and 7 pre-answer samples included one stable GPU, WebContent, app and networking process each. The off arm's active-start sample arrived 2.475s late (legacy separate active-window boundary criterion rejects it), so active-relative values are unavailable; complete answer-to-result peak remains covered and measured. Both numeric gates failed. The on arm reached severe GPU growth near 380s shortly after an emotion-to-listen transition. The off arm peaked near 69s after a source switch; a 10s frame window later had zero presented callbacks. The matched pair supports a strong contribution from handheld compositing to peak growth, but disabling it does not solve the underlying source churn or cadence; one run per arm doesn't establish population-level performance. Do not silently disable the production motion or lower iPhone 13 quality. Next compare bare native video loop and serial source switches on the same Apple runtime, independent of game scripting. No change shipped.

[Graph](matched.svg) | [Aggregate measurements](metrics.json)
