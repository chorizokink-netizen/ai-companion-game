"""Portable installer checks; real batch, CUDA and inference are separate gates."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import install_neural as setup


def record(name, data):
    return {"file": name, "bytes": len(data), "sha256": sha256(data).hexdigest()}


class InstallerIntegrity(unittest.TestCase):
    def assert_rejected_preserving_existing(self, content):
        with TemporaryDirectory() as work:
            root = Path(work)
            (root / "incoming").write_bytes(content)
            target = root / "existing"
            target.write_bytes(b"keep existing")
            with self.assertRaises(ValueError):
                setup.transfer(target, record("existing", b"desired"), lambda: (root / "incoming").open("rb"))
            self.assertEqual(target.read_bytes(), b"keep existing")
            self.assertEqual(set(root.iterdir()), {root / "incoming", target})

    def test_bad_hash_is_not_activated(self):
        self.assert_rejected_preserving_existing(b"corrupt")

    def test_excess_size_is_not_activated(self):
        self.assert_rejected_preserving_existing(b"flooding")

    def test_repair_and_cached_reuse(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            src, tmp = root / "known", root / "local" / "model"
            src.write_bytes(b"known good")
            entry = record("known", src.read_bytes())
            setup.transfer(tmp, entry, lambda: src.open("rb"))
            self.assertTrue(setup.verify(tmp, entry))
            setup.transfer(tmp, entry, lambda: self.fail("no download is needed"))

    def test_piper_config_crlf_is_canonical_but_binary_is_not_normalized(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            source, target = root / "git", root / "models"
            source.mkdir()
            config = "uk_UA-ukrainian_tts-medium.onnx.json"
            expected = b'{\n"sample_rate":22050\n}\n'
            (source / config).write_bytes(expected.replace(b"\n", b"\r\n"))
            (source / "voice.onnx").write_bytes(b"binary\r\n")
            manifest = {"piper": [record(config, expected), record("voice.onnx", b"binary\r\n")]}
            with patch.object(setup, "MANIFEST", manifest):
                setup.install_piper_from_checkout(source, target)
                self.assertEqual((target / config).read_bytes(), expected)
                self.assertEqual((target / "voice.onnx").read_bytes(), b"binary\r\n")
                (source / config).write_bytes(expected.replace(b"22050", b"44100"))
                with self.assertRaisesRegex(ValueError, "pinned SHA-256"):
                    setup.install_piper_from_checkout(source, target)
                self.assertEqual((target / config).read_bytes(), expected)

    def test_torch_cache_must_match_exact_pin(self):
        with TemporaryDirectory() as work:
            wheel = Path(work) / setup.TORCH_WHEEL
            wheel.write_bytes(b"fixture")
            with patch.dict(setup.os.environ, {"NEURAL_TORCH_WHEEL": str(wheel)}):
                with self.assertRaisesRegex(ValueError, "pinned Windows CUDA wheel"):
                    setup.torch_requirement()
                with patch.object(setup, "TORCH_SHA256", sha256(b"fixture").hexdigest()):
                    req = setup.torch_requirement()
                    self.assertTrue(req.startswith("torch @ file:"))
                    self.assertTrue(req.endswith("#sha256=" + setup.TORCH_SHA256))

    def test_offline_adapter_check_checks_both_roots(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            (root / "ampixa-other").mkdir()
            (root / "piper").mkdir()
            a = root / "ampixa-other" / "face"
            p = root / "piper" / "voice"
            a.write_bytes(b"face")
            p.write_bytes(b"voice")
            pin = {"ampixa": [record("face", b"face")], "piper": [record("voice", b"voice")]}
            with patch.object(setup, "MODELS", root), patch.object(setup, "MANIFEST", pin):
                setup.verify_models(a.parent)
                p.write_bytes(b"fake!")
                with self.assertRaisesRegex(ValueError, "voice"):
                    setup.verify_models(a.parent)


if __name__ == "__main__":
    unittest.main()
