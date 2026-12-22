# Interrupted first full comparison

[Exact CI run 50952925661](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/50952925661), head 790e185a38084ca7093fe76af55a5bc2b581b3cd, keeps the full per-process samples in its two artifacts. The plots here show the data the recorder actually captured; they are not passing evidence.

| Profile | Before | After |
| --- | --- | --- |
| iPhone 13 | Page crashed after ~8 min | Page crashed after ~12 min |
| iPhone SE | Finished 20 min at +18.3 MB | Page crashed after ~15 min; last PSS sample was +45.0 MB relative to start |

The crash cause is not confirmed. The next comparison keeps the same fixture, profile, duration and 30 MB budget, raises only the container's shared-memory capacity, and records the actual capacity, usage and process output on failure.
