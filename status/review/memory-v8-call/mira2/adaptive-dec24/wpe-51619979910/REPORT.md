# Adaptive Mira 2 — WPE smoke, 24 Dec 2026

Exact test commit `d21eec7e37d00c65ba53d41f963e54478f251879`, public CI run 51619979910. This is Linux WPE software rendering (PSS), not Apple simulator or physical iPhone; no 20-minute run completed. Both used one active media path, one sourced element, one slot, zero live Blob URLs, and only Mira 2.

| Profile | Native video | Active duration | Turns | Active peak | Full Answer-to-last peak* | Active end | Measured frames / duration |
|---|---|---:|---:|---:|---:|---:|---:|
| SE | 360×640 | 16.511 s | 2 | +48.944 MB | +272.857 MB | unavailable — page closed | 471 / 16.511 s = 28.53 FPS (partial) |
| 13 | 1080×1920 | 60.090 s | 5 | +4.878 MB | +508.334 MB | −22.864 MB | 1764 / 60.090 s = 29.36 FPS |

*Derived from the original pre-Answer PSS sample to max startup/active PSS, not a separately validated steady baseline. Large startup increases must not be hidden by beginning the gate after first frame. SE's page closed unexpectedly; cgroup OOM events were zero, no app-level errors in the recorded data. On 13, cadence failed >=29.5; its active peak did not include startup.

Artifact ZIP SHA-256 verified against GitHub: SE `5f933f7aec891f712a90b27fa9a4816ba73e43ce76e16af6db126763622882de`; 13 `4b81faab1e8f9057242593b74f58e1204bced0e7e9c6ea58f974f13bb4739388`. Raw system metadata is not copied into this report. The curated graph includes only time and aggregate PSS values (no process paths or raw system metadata). Apple run 51619445330 remained queued at 16:09 UTC.

No release, no claims of 30 MB/30 FPS acceptance. Proceed with a bounded 270×480 SE-only diagnostic and asynchronous native teardown boundary; iPhone 13 keeps its existing 1080×1920 V8 clips. Strict Apple gate must validate and enforce pre-Answer through end peak as well as active peak and cadence.
