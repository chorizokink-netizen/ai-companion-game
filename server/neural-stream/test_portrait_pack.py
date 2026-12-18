import hashlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from ampixa_adapter import Adapter
from portrait_pack import ENV_IDS, ENV_PACK, load_selected_portraits


def image_bytes(size=(360, 640), fmt="JPEG", **kwargs):
    output = io.BytesIO()
    Image.new("RGB", size, (154, 127, 120)).save(output, fmt, **kwargs)
    return output.getvalue()


class PortraitPackTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.records = {}
        self.write_image("mira-1", image_bytes())
        self.write_image("marko-3", image_bytes())

    def write_image(self, image_id, data):
        (self.root / (image_id + ".jpg")).write_bytes(data)
        self.records[image_id] = hashlib.sha256(data).hexdigest()
        self.write_manifest()

    def write_manifest(self):
        (self.root / "manifest.json").write_text(json.dumps({
            "version": 1, "portraits": self.records,
        }), encoding="utf-8")

    def test_select_independently_leaving_other_character_default(self):
        picked = load_selected_portraits(self.root, {"mira": "mira-1"})
        self.assertEqual(picked, {"mira": ("mira-1", (self.root / "mira-1.jpg").read_bytes())})
        self.assertEqual(load_selected_portraits(None, {}), {})
        self.assertEqual(load_selected_portraits("missing", {}), {})

    def test_select_both_characters(self):
        pairs = load_selected_portraits(self.root, {"mira": "mira-1", "mark": "marko-3"})
        self.assertEqual([pairs[k][0] for k in ("mira", "mark")], ["mira-1", "marko-3"])

    def test_requires_pack_with_explicit_choice(self):
        with self.assertRaisesRegex(ValueError, ENV_PACK):
            load_selected_portraits(None, {"mira": "mira-1"})

    def test_server_adapter_consumes_env_before_loading_gpu(self):
        with patch.dict(os.environ, {ENV_PACK: str(self.root), ENV_IDS["mira"]: "marko-3", ENV_IDS["mark"]: ""}):
            with self.assertRaisesRegex(ValueError, "Unknown portrait candidate"):
                Adapter()

    def test_rejects_things_that_are_not_character_specific_ids(self):
        for value in ("marko-3", "../mira-1", "https://example.com/image.jpg", "mira-9"):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "Unknown portrait"):
                load_selected_portraits(self.root, {"mira": value})

    def test_rejects_unlisted_id(self):
        with self.assertRaisesRegex(ValueError, "not listed"):
            load_selected_portraits(self.root, {"mira": "mira-2"})

    def test_rejects_tampered_file(self):
        (self.root / "mira-1.jpg").write_bytes(b"edited")
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            load_selected_portraits(self.root, {"mira": "mira-1"})

    def test_rejects_valid_but_wrong_format_and_wrong_aspect(self):
        self.write_image("mira-1", image_bytes(fmt="PNG"))
        with self.assertRaisesRegex(ValueError, "JPEG"):
            load_selected_portraits(self.root, {"mira": "mira-1"})
        self.write_image("mira-1", image_bytes((360, 600)))
        with self.assertRaisesRegex(ValueError, "9:16"):
            load_selected_portraits(self.root, {"mira": "mira-1"})

    def test_rejects_exif_orientation(self):
        exif = Image.Exif()
        exif[274] = 6
        self.write_image("mira-1", image_bytes(exif=exif))
        with self.assertRaisesRegex(ValueError, "EXIF"):
            load_selected_portraits(self.root, {"mira": "mira-1"})

    def test_rejects_duplicate_manifest_keys(self):
        bogus = '{"version": 1, "version": 1, "portraits": {}}'
        (self.root / "manifest.json").write_text(bogus, encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            load_selected_portraits(self.root, {"mira": "mira-1"})

    def test_rejects_malformed_hash(self):
        self.records["mira-1"] = "not-a-hash"
        self.write_manifest()
        with self.assertRaisesRegex(ValueError, "Invalid portrait manifest record"):
            load_selected_portraits(self.root, {"mira": "mira-1"})

    def test_stops_symlink_to_other_directory(self):
        with tempfile.TemporaryDirectory() as external:
            external_path = Path(external) / "mira-1.jpg"
            local = self.root / "mira-1.jpg"
            local.replace(external_path)
            try:
                local.symlink_to(external_path)
            except OSError:
                self.skipTest("directory does not grant symlink creation")
            with self.assertRaisesRegex(ValueError, "inside the portrait pack"):
                load_selected_portraits(self.root, {"mira": "mira-1"})
