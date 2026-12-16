# Call life 2

- The opening and reply waves share the chest-up framing. The right hand fits beside the face; the shrug lifts both shoulders without touching the camera or overriding swipe and pinch.
- Browser speech start/end fixtures exercise a quiet acknowledgment nod after a speech pause, a second listening posture, a blink, and a thinking glance that returns to the lens.
- The [five 390 x 844 frames](review/call-life-2/) are from Chromium emulating an iPhone 13. Browser recognition and synthesis are simulated for reproducibility; no physical iPhone or live microphone is claimed.
- Reproduce: `npm run build -- --mode review --outDir dist-call`, then `node scripts/ci-webkit-call-life-2.mjs` (WebKit by default, `CALL_ENGINE=chromium` for Chromium). Set `CALL_AVATAR=male` to test Marko without overwriting the five frames.
