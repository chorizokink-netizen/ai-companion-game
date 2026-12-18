# Resume Kit · MuseTalk V3

On the render PC, copy `resume_and_publish_v3.ps1`, `resume_v3.ps1`, and `resume_v3.py` from this review directory into the **existing** `quiet-lipsync-v2` staging directory. Use the existing Git checkout, MuseTalk assets and Python environment; this kit installs nothing.

- Run `powershell -NoProfile -File .\resume_and_publish_v3.ps1 -VerifyOnly` to verify the target and the seven frozen files without rendering or publishing.
- Run `powershell -NoProfile -File .\resume_and_publish_v3.ps1` to first publish (or verify on the remote) the exact 10×4 sheet and six A/B clips, then resume only genuinely pending utterances. The monitor calls this entry point once the PC is reachable; this kit does not wake the machine or install a startup task.
- The target is only `call-neural-stream`. It refuses dirty or diverged tracked state, differences from the frozen review hashes, and an unexpected remote. Push is non-force. If the renderer is active, it exits without creating a second job. A stale lock requires confirming that its recorded process is gone before recovery.
- It does **not** assume 235 finished / 83 pending. On the first verified inventory, 106 of 318 had valid receipts, matching original AAC, 25 FPS timing and matching hashes. Those 106 remain in place; 212 missing went into a separate directory. On subsequent runs, the same checks also skip verified newly rendered outputs.
- The six experimental packages are not replacements for active packs. V4 is excluded from selection for this task; no production files or `main` are changed.

Windows verification: in an isolated bare-repo fixture, exact 7-file push happened before the render stub; rerun made no second commit; one modified asset blocked the runner. The real remote independently verified the seven existing assets, and the wrapper detected and skipped the active GPU job.
