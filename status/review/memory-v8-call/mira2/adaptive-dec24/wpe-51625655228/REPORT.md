# SE 270×480 loop reload candidate — startup failure, 24 Dec 2026

Exact test commit 70419b23c67bc43b7dde13b38663c19ec1dc8089; public CI run 51625655228. Build succeeded, but the WPE app never reached the initial listening state before the 20-second readiness timeout; the browser recorded a crash. The greeting and listening MP4s were each requested sequentially, with one active path. No network request errors, app errors, or Linux cgroup OOM events were recorded. No active performance samples, no turns, and no loop-reload intervention observed. This is neither a success nor a test of the new recovery logic.

The startup trace contains 132 samples, max +238.027 MB versus the single pre-Answer PSS sample. The original verified artifact SHA-256 is 12174dd85e92d58093e748cc17a191daecfb54bc044bdd6d9d04a3be83057a0d; private digest verified. Aggregate graph only, no raw system metadata. Apple iOS18.5 native tests remain independent.
