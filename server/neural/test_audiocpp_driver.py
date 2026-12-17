"""FFmpeg bridge contract test; fixture pixels are not model inference."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave

DRIVER = Path(__file__).with_name("audiocpp_driver.py")


@unittest.skipUnless(os.name != "nt" and shutil.which("ffmpeg"), "needs FFmpeg and POSIX script execution")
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
p=Path(sys.argv[sys.argv.index("--out-dir")+1])
for i in range(13):
 size=(64*64*3) if "--broken" not in Path(__file__).name else 2
 (p/f"talkinghead_video_{i:06}.rgb").write_bytes(bytes([65])*size)
print("[info][talkinghead] RGB output: 64x64, 25 fps")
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

    def test_invalid_weights_fail_closed(self):
        self.model.write_bytes(b"fake")
        r=self.invoke()
        self.assertEqual(r.returncode,2)
        self.assertEqual(r.stdout,b"")
        self.assertIn(b"GGUF header",r.stderr)


if __name__=="__main__":
    unittest.main()
