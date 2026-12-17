"""Offline checks for the optional portable installer."""
import hashlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import setup_rtx4060 as setup


def archive(entries):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as file:
        for name, body in entries.items():
            file.writestr(name, body)
    return data.getvalue()


def artifacts(blobs):
    return tuple((name, len(body), hashlib.sha256(body).hexdigest(), "https://example.test/")
                 for name, body in blobs.items())


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.dest = self.root / "private" / "rtx4060"
        self.blobs = {
            "bin.zip": archive({"audiocpp_cli.exe": b"not an executable", "ggml-cuda.dll": b"stub"}),
            "runtime.zip": archive({"cudart64_12.dll": b"x", "cublas64_12.dll": b"y",
                                    "cublasLt64_12.dll": b"z", "cufft64_11.dll": b"w"}),
            "test.gguf": b"GGUF fixture",
        }
        self.addCleanup(patch.stopall)
        patch.object(setup, "DEST", self.dest).start()
        patch.object(setup, "ARTIFACTS", artifacts(self.blobs)).start()
        patch.object(setup.platform, "system", return_value="Windows").start()
        patch.object(setup.platform, "machine", return_value="AMD64").start()
        patch.object(setup.shutil, "disk_usage", return_value=type("Disk", (), {"free": 1 << 40})()).start()
        self.http = patch.object(setup, "build_opener").start()
        self.http.return_value.open.side_effect = lambda request, **_: io.BytesIO(
            self.blobs[request.full_url.rsplit("/", 1)[1]])

    def test_explicit_install_and_idempotent_verify(self):
        setup.install()
        setup.validate(self.dest)
        self.assertTrue((self.dest / "setup-lock.json").is_file())
        self.assertFalse(any(self.dest.parent.glob("rtx4060-stage-*")))
        self.assertEqual(self.http.return_value.open.call_count, 3)
        setup.install()
        self.assertEqual(self.http.return_value.open.call_count, 3)

    def test_bad_hash_publishes_no_partial_runtime(self):
        self.blobs["test.gguf"] = b"aaaaaaa12345"
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            setup.install()
        self.assertFalse(self.dest.exists())
        self.assertFalse(any(self.dest.parent.glob("rtx4060-stage-*")))

    def test_zip_entry_cannot_escape_staging(self):
        bad = self.root / "bad.zip"
        bad.write_bytes(archive({"../escaped.txt": b"no"}))
        with self.assertRaisesRegex(ValueError, "unsafe"):
            setup.extract(bad, self.root / "staging")
        self.assertFalse((self.root / "escaped.txt").exists())

    def test_other_os_cannot_install(self):
        with patch.object(setup.platform, "system", return_value="Linux"):
            with self.assertRaisesRegex(ValueError, "only for Windows x64"):
                setup.install()
        self.http.assert_not_called()
        self.assertFalse(self.dest.parent.exists())


if __name__ == "__main__":
    unittest.main()
