#!/usr/bin/env python3
"""Exercise the timestamp checks and a known spill outside the mouth."""
import subprocess as sp
import tempfile
import unittest
from pathlib import Path

from frame_qa import Media, compare, digest


def make(dst, *, fps=25, draw="null", duration="0.20"):
    sp.run([
        "ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=gray:s=240x426:r={fps}:d={duration}",
        "-vf", draw, "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p",
        "-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709", str(dst),
    ], check=True)


def media(a,b):
    return Media("mira-1","listen",True,a,b,{"sha256":digest(a)},{"sha256":digest(b)},None)


class FrameQaTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.a = Path(self.temp.name,"a.mp4")
        self.b = Path(self.temp.name,"b.mp4")
        make(self.a)

    def tearDown(self):
        self.temp.cleanup()

    def test_self_pair_counts_and_preserves(self):
        receipt, rows, thumbs = compare(media(self.a,self.a))
        self.assertEqual(len(rows),5)
        self.assertEqual(receipt["kind"],"silent")
        self.assertEqual(receipt["numeric_flags_review_required"],[])
        self.assertEqual(receipt["frame_metric_summaries"]["outside_mae_luma"]["max"],0)
        self.assertGreaterEqual(len(thumbs),3)

    def test_all_frame_sheet_contains_indexed_page_for_listening(self):
        m=media(self.a,self.a)
        root=Path(self.temp.name,"filmstrips")
        m=Media(m.portrait,m.phrase,m.state,m.before,m.after,m.before_row,m.after_row,None,root)
        receipt,_,_=compare(m)
        self.assertEqual(receipt["optional_all_frame_strip_pages"],["frames-01.webp"])
        self.assertTrue((root/"mira-1/state-listen/frames-01.webp").is_file())

    def test_outside_mouth_spill_is_flagged_even_on_silent_controls(self):
        make(self.b,draw="drawbox=x=3:y=3:w=48:h=60:color=white:t=fill")
        receipt, _, _ = compare(media(self.a,self.b))
        self.assertIn("outside_scope",receipt["numeric_flags_review_required"])

    def test_diff_pts_hard_failure(self):
        # Both inputs have five frames, but not the same presentation timeline.
        make(self.b, fps=20, duration="0.25")
        with self.assertRaisesRegex(ValueError,"presentation timeline"):
            compare(media(self.a,self.b))

    def test_manifest_digest_hard_failure(self):
        m=media(self.a,self.a)
        m.after_row["sha256"]="0"*64
        with self.assertRaisesRegex(ValueError,"manifest hash"):
            compare(m)

    def test_silence_sidecar_hard_failure(self):
        self.a.with_suffix(".m4a").write_bytes(b"unexpected audio")
        with self.assertRaisesRegex(ValueError,"silent state unexpectedly"):
            compare(media(self.a,self.a))


if __name__=="__main__":
    unittest.main()
