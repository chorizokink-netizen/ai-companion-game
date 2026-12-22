# Latest reviewed V8 1080p memory comparison

[Exact CI run 50975297734](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/50975297734), head `f64423e9ec9e11f2e5f2a1cd32473c3662694e17`, with the Debian GStreamer GL plugin available. Plots and sampled PSS series are checked in beside this note. CI artifacts contain full JSON, process-level samples and browser logs.

| WebKit profile | Before | After |
| --- | --- | --- |
| iPhone 13 | WPE web process crashed; 338 s of samples, no full baseline | Full 1,200 s / 100 turns; +128,928,768 bytes; fails 30 MB gate |
| iPhone SE | Full 1,200 s / 100 turns; −898,048 bytes | Full 1,200 s / 100 turns; +54,417,408 bytes; fails 30 MB gate |

The two-clip bound held: at most two live Blob URLs, one active video source and zero at hang-up on both completed candidates. With GStreamer GL installed the first few minutes still contain most of the growth, primarily in the native WebKit web process; the later samples broadly plateau. These data do not establish an unbounded leak, but both completed candidates exceed the defined gate. No OOM was recorded; the iPhone 13 baseline again terminated with the fatal decoded metadata error “1088x1920 instead of 1080x1920”. This measures real 1080×1920 silent V8 visuals in Linux WebKit profiles, not physical iPhones or voiced release assets. No PR was opened: #138 was still open and the acceptance gate failed.
