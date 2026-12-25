# Native simulator screenshots from completed 20-minute diagnostic

Run 51641110014, head e98509b14b009ed74c994edb94e1e36babc320dc. Apple iOS18.5 iPhone SE (3rd generation) / iPhone 13, actual simulator screenshot at first active frame and after the full test/hang-up, selected as requested on 25 Dec. WebP conversions at the exact original screen dimensions, no crop, face modification or compositing. Original PNG and converted SHA-256 values in screenshots.json. Only synthetic simulator status bar and game content; no personal environment metadata. These shots evidence the diagnostic UI, not a passed runtime gate or production approval.

- [SE active](iphone-se-full-active.webp) / [SE ended](iphone-se-full-end.webp)
- [iPhone 13 active](iphone13-full-active.webp) / [iPhone 13 ended](iphone13-full-end.webp)
- [Metrics](../README.md): actual SE +56.009 MB and 13 27.860 FPS; both fail.

Existing source AAC streams are non-silent on offline decode (not proof of native playout): intro-day RMS 0.104185; intro-night 0.124378; rich 0.132915; 48k mono. Exact encoded streams are preserved in MSE diagnostic remux. No new audio or character.
