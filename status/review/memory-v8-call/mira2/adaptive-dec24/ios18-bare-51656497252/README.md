# Apple bare native codec/source-churn controls — 24 Dec 2026

Run 51656497252, commit 65d4db083ee5b9b411505558e6bfbbf4e1cbb148. iPhone 13 iOS 18.5 arm64 simulator, 1080 × 1920 same source-bound H.264 30 FPS clips. One bare inline HTMLVideoElement, no game code, iframe, canvas, animation or CSS transforms. Fresh simulator case on same Apple host. Both greeting→listen; second switches repeatedly to existing rich, smile and empathy before returning to listening. No prefetch; one active media source/path/slot, no Blob, released at end.

| Case | Elapsed | FPS / worst 10s | Observed full peak increase (lower bound) | Native GPU peak |
|---|---:|---:|---:|---:|
| Bare loop | 420.093s | 28.372 / 24.2 | +79.480 MB | 73.08 MB |
| Bare serial switch | 420.053s | 25.106 / 7.772 | +302.042 MB | 297.84 MB |

MB = 10^6 bytes. Native sampler returned exactly one stable GPU, WebContent, app and networking process in each observed sample, but each arm had one 3.66/3.77s sampling gap. Both strict coverage gates failed: reported maxima are lower bounds, still individually above the 30 MB cap. No runtime audio PCM proof (one greeting start, two starts in switch arm). The switch arm completed 35 intended transition cycles, and its peak around 43.686s was near empathy-to-listen. The bare loop peak around 362.601s occurred in listening; mean cadence was below 30 even without game. Thus native platform/decoder contributes independently; serial source churn aggravates the problem, and higher GPU growth with handheld on is established separately in the matched motion pair. This does not prove a monotonic JS leak or a physical-device bound. Both fail; no release.

The fixture was independently downloaded and checked against its archive and tar SHA checks. Existing 1080 clips in this test, including greeting/listen/empathy/smile/rich, are already H.264 High level 4.0, yuv420p, no B frames, one reference frame; dropping refs/B frames is not a new optimization. No protected source content or raw runtime metadata in this report.

[Graph](matched.svg) | [Aggregate metrics](metrics.json)
