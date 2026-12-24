# Native video playback clock: [run 51555192191](https://github.com/chorizokink-netizen/ai-companion-game/actions/runs/51555192191)

Candidate d763dff454f9e8a1c6d242d0d4a119e540387452 sets defaultPlaybackRate and playbackRate before native src/play only if necessary, not mid-playing. One sourced native 1080×1920 video, metadata preload, immediate release, no blobs / canvas frame decoding; original files unchanged. Five player unit tests passed locally. Media-time progression instrumentation now rejects truncated rich speech and missing full greeting.

| WPE WebKit mobile viewport emulation (60s) | Peak PSS Δ MB | Final Δ MB | Actual presented FPS | Rich speech presented to |
|---|---:|---:|---:|---:|
| iPhone 13 | +188.74 | -70.39 | 29.15 | 4.166666s |
| iPhone SE | +90.66 | +81.49 | 28.99 | 4.166666s |

Prior candidate stalled at 0.270s during day rich speech; exact same media now presented through its end in both profiles. Improvement is observed, not proof of exact native allocator. iPhone 13 peak occurred time17.914s while idle listening: WebProcess +223.33MB from baseline, MiniBrowser shrank about34.57MB. SE peak time20.088s while idle listening: WebProcess +92.19MB. Both one active path/source/slot and zero Blob. Both missing full recorded greeting, iPhone13 below 29.5 FPS criterion; both smoke jobs failed, 1200-second acceptance skipped. Native frame clocks improved but release criteria not satisfied.

Raw gzipped receipt, sampled CSV, PSS plot and viewport screenshot. Original screenshots in CI artifact. Next candidate retains current listening during cold exact audio prepare and permits only meaningful nonredundant optional expressions, with thresholds and required turn count unchanged.
