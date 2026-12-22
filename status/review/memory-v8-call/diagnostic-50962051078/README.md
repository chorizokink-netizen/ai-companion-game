# Second V8 1080p comparison

[Exact CI run 50962051078](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/50962051078), head `6de1d89ee7248b0d149c1aae80f9dd55495b5e22`. Raw five-second samples, teardown results and browser logs are in the workflow artifacts.

| Profile | Before | After |
| --- | --- | --- |
| iPhone 13 | WPE web process crashed; 132 s of samples, no full baseline | Full 1,200 s, 100 turns, +57.66 MB; fails the 30 MB gate |
| iPhone SE | Full 1,200 s, 100 turns, +27.86 MB | Full 1,200 s, 100 turns, +24.14 MB; passes the 30 MB gate |

The browser drew verified 1080×1920 frames with at most one video source and two Blob URLs. This is native Linux WebKit with authentic silent V8 state clips; it is not iOS hardware or recorded speech acceptance. The iPhone 13 candidate grew chiefly in the WPE Web process (+60 MB), not the network process. No OOM was recorded and shared-memory usage was only 225,280 bytes in the captured samples. Browser stderr repeatedly reports that the GStreamer GL video sink is unavailable; the iPhone 13 baseline aborts with the fatal decoded metadata mismatch “1088x1920 instead of 1080x1920”. The subsequent CI comparison installs and checks [Debian's GL video plugins](https://packages.debian.org/trixie/gstreamer1.0-gl) in both arms without changing the source clips, browser profiles, benchmark workload or acceptance gate. The change is an environment correction, not proof of a product memory fix.
