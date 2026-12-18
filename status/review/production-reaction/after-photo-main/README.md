# In-game Video reaction after the #110 photo merge

This replaces the older pre-photo performance comparison for release review. Measured on exact photo main b4b59a981a6f85995bdd1fdec13ea807b15bc5b7. The [post-V8 main scope proof](post-v8-main-scope-proof.json) confirms that none of the verified production inputs changed in c78ae5ca2a4496aa137e148751c6ecfaf1d959a8. See [fixture provenance](provenance.json).

The ordinary production app and opt-in Video iframe were built from this candidate on the exact photo merge. Both engines used byte-matching root/Video shell, app module, candidate iframe script, CSS, Piper worker, both service workers and signed reaction assets.

50 identical keyed inputs per variant per engine, 25 on each of the two supported portraits. Same compiled code in all four runs; only the passive back-slot preparation switch differed. Each visual mark requires a decoded frame, nonzero opacity and a paint opportunity; columns are p50 / p95 / max, milliseconds.

| Engine / measure | Disabled | Enabled |
|---|---:|---:|
| Chromium 159.0.8154.110, first visible reaction | 95.4 / 119.6 / 134.2 | 41.4 / 50.3 / 90.3 |
| Chromium 159.0.8154.110, full opacity | 254.8 / 284.1 / 288.6 | 208.6 / 234 / 254 |
| Chromium 159.0.8154.110, visible return to listening | 821.5 / 855.9 / 873.1 | 760.5 / 793.5 / 801.6 |
| Chromium 159.0.8154.110, first speech dispatch | 741.6 / 1558.5 / 2139 | 735.3 / 1215.8 / 1269.4 |
| Chromium 159.0.8154.110, first frame ≤300 ms | 50/50 | 50/50 |
| Chromium 159.0.8154.110, first frame shown | 50/50 | 50/50 |
| Chromium 159.0.8154.110, prepared decoded frame used | 0/50 | 49/50 |
| WPE WebKit build 2336, first visible reaction | 166 / 285 / 459 | 60 / 99 / 224 |
| WPE WebKit build 2336, full opacity | 312 / 426 / 618 | 203 / 212 / 224 |
| WPE WebKit build 2336, visible return to listening | 873 / 1098 / 1183 | 744 / 971 / 1124 |
| WPE WebKit build 2336, first speech dispatch | 638 / 1264 / 1439 | 603 / 1019 / 1094 |
| WPE WebKit build 2336, first frame ≤300 ms | 48/50 | 50/50 |
| WPE WebKit build 2336, first frame shown | 50/50 | 50/50 |
| WPE WebKit build 2336, prepared decoded frame used | 0/50 | 50/50 |

The audio clock measures first dispatch, not audible PCM. Preparation starts after this event; measured speech dispatch timing is shown separately. WebKit is an iPhone 13 browser profile, not physical Safari. These are local Vite/loopback runs with no production rollout or paired-PC call.

[Matched summary](extended-summary.json) · [Chromium disabled](extended-chromium-baseline.json) · [Chromium enabled](extended-chromium-prewarm.json) · [WebKit disabled](extended-webkit-baseline.json) · [WebKit enabled](extended-webkit-prewarm.json).
