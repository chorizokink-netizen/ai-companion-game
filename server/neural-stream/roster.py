"""Neural renderer's projection of the web and package release roster."""
import json
from pathlib import Path

_RELEASE_ROSTER = Path(__file__).resolve().parents[2] / "shared" / "companion-roster.json"
MARKO_ENABLED = json.loads(_RELEASE_ROSTER.read_text(encoding="utf-8"))["markoEnabled"] is True
CHARACTERS = ("mira", "mark") if MARKO_ENABLED else ("mira",)
