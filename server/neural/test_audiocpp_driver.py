"""FFmpeg bridge contract test; fixture pixels are not model inference."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave

from portrait_framing import cover_filter, head_crop

DRIVER = Path(__file__).with_name("audiocpp_driver.py")


@unittest.skipUnless(os.name != "nt" and shutil.which("ffmpeg") and shutil.which("ffprobe"), "needs FFmpeg and POSIX script execution")
class RGBBridge(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        d = Path(self.temp.name)
        self.model = d / "fake.gguf"
        self.model.write_bytes(b"GGUF fixture")
        self.photo = d / "portrait.jpg"
        # Tiny RGB PPM decoded by FFmpeg via its actual magic despite the
        # transport's JPG-only suffix; no third-party image is used.
        self.photo.write_bytes(b"P6\n128 128\n255\n" + bytes([90,140,175]) * (128*128))
        self.audio = d / "short.wav"
        with wave.open(str(self.audio),"wb") as w:
            w.setparams((1,2,16000,0,"NONE","not compressed"))
            w.writeframes(bytes(16000))
        self.cli = d / "audiocpp_cli"
        self.cli.write_text("#!" + sys.executable + "\n" + '''
import sys
from pathlib import Path
import subprocess
p=Path(sys.argv[sys.argv.index("--out-dir")+1])
opts={item.split("=",1)[0]:item.split("=",1)[1] for prev,item in zip(sys.argv,sys.argv[1:]) if prev=="--request-option"}
assert opts["paste_back"]=="true" and opts["conditioning"]=="source"
assert subprocess.check_output(["ffprobe","-v","error","-show_entries","stream=width,height","-of","csv=p=0:s=x",opts["reference_image_file"]]).strip()==b"360x640"
w,h=(64,64) if "--square" in Path(__file__).name else (36,64)
shape=b"".join(bytes([205,55,30] if (x-w/2+.5)**2+(y-h/2+.5)**2<=7**2 else [35,110,147]) for y in range(h) for x in range(w))
for i in range(13):
 rgb=shape if "--broken" not in Path(__file__).name else b"xx"
 (p/f"talkinghead_video_{i:06}.rgb").write_bytes(rgb)
print(f"[info][talkinghead] RGB output: {w}x{h}, 25 fps")
''')
        self.cli.chmod(0o700)

    def invoke(self, cli=None):
        return subprocess.run([sys.executable,str(DRIVER),"--cli",str(cli or self.cli),"--model",str(self.model),
            "--portrait",str(self.photo),"--audio",str(self.audio),"--width","128","--height","160",
            "--fps","24","--device","cpu","--mode","idle"],capture_output=True,timeout=30)

    def test_exact_rgb_frames_and_no_log_bytes_in_pipe(self):
        r=self.invoke()
        self.assertEqual(r.returncode,0,r.stderr.decode())
        self.assertEqual(len(r.stdout),128*160*3*12)

    def test_rejects_bad_frame_sequence_before_any_output(self):
        broken=self.cli.rename(self.cli.with_name("fixture--broken"))
        r=self.invoke(broken)
        self.assertEqual(r.returncode,2)
        self.assertEqual(r.stdout,b"")
        self.assertIn(b"frame sequence",r.stderr)

    def test_non_paste_back_raw_framing_fails_closed(self):
        square=self.cli.rename(self.cli.with_name("fixture--square"))
        r=self.invoke(square)
        self.assertEqual(r.returncode,2)
        self.assertEqual(r.stdout,b"")

    def test_no_matte_and_circle_proportions_survive_portrait_crop(self):
        r=self.invoke();self.assertEqual(r.returncode,0,r.stderr.decode())
        w,h=128,160
        first=r.stdout[:w*h*3]
        for x,y in [(0,0),(w-1,0),(0,h-1),(w-1,h-1),(w//2,0),(w//2,h-1)]:
            at=(y*w+x)*3
            self.assertGreater(first[at+2],120,"crop acquired a black border")
        shape=[(i%w,i//w) for i in range(w*h) if first[i*3]>170 and first[i*3+2]<65]
        self.assertGreater(len(shape),1300)
        xs,ys=zip(*shape)
        self.assertLessEqual(abs((max(xs)-min(xs))-(max(ys)-min(ys))),2,"circle was stretched")

    def test_invalid_weights_fail_closed(self):
        self.model.write_bytes(b"fake")
        r=self.invoke()
        self.assertEqual(r.returncode,2)
        self.assertEqual(r.stdout,b"")
        self.assertIn(b"GGUF header",r.stderr)


class PortraitFraming(unittest.TestCase):
    def test_portrait_crop_is_exact_with_head_at_about_35_percent(self):
        w,h,x,y=head_crop(800,1200,[282,310,465,650])
        self.assertEqual(w*16,h*9)
        self.assertAlmostEqual(340/h,.35,delta=.015)
        self.assertAlmostEqual((480-y)/h,.39,delta=.015)
        self.assertAlmostEqual((373.5-x)/w,.50,delta=.015)
        self.assertNotIn("pad",cover_filter(360,640))

    def test_framing_rejects_photos_with_too_little_surrounding_room(self):
        with self.assertRaisesRegex(ValueError,"more room"):
            head_crop(360,640,[70,40,260,480])
        with self.assertRaisesRegex(ValueError,"outside"):
            head_crop(360,640,[70,-40,260,480])


if __name__=="__main__":
    unittest.main()
