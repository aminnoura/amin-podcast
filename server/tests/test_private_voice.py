"""Amin's Piper voice is only offered where its private files are."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from podcast import synth

SHOW = """
import json
from podcast.script import DEFAULT_CAST
from podcast.sound import Sound
from podcast.voices import VOICES, needs_marks
by_id = {v.id: v for v in VOICES}
print(json.dumps({
    "offered": [v.id for v in VOICES if v.available], "names": {k: h.voice_id for k, h in DEFAULT_CAST.items()},
    "vox": by_id["amin_vox"].script_name, "marks": needs_marks("amin"),
    "slower": {k: h.speed for k, h in Sound(hosts=[{"name": "Amin", "voice": "amin", "speed": 0.8}]).cast().items()},
}))
"""


@pytest.fixture
def start(tmp_path):
    """What a server with this data folder offers. The voices are looked up when it starts."""
    def run(*files: str) -> dict:
        folder = tmp_path / "voices"
        folder.mkdir(exist_ok=True)
        for name in files:
            (folder / name).write_bytes(b"x")
        env = os.environ | {"DATA_DIR": str(tmp_path), "VOX_PYTHON": "/nowhere"}
        out = subprocess.run([sys.executable, "-c", SHOW], cwd=Path(__file__).parent.parent, env=env,
                             capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    return run


def test_offered_with_its_files(start):
    found = start("amin.onnx", "amin.onnx.json")
    assert "amin" in found["offered"] and found["names"]["امین"] == found["names"]["amin"] == "amin"
    assert found["marks"] and found["slower"]["امین"] == 0.8
    assert found["vox"] == "امین وکس"


@pytest.mark.parametrize("files", [(), ("amin.onnx",)])
def test_hidden_without_them(start, files):
    found = start(*files)
    assert "amin" not in found["offered"] and "امین" not in found["names"]
    assert found["vox"] == "امین"


def test_a_new_model_is_not_mixed_with_old_sentences(tmp_path, monkeypatch):
    model = tmp_path / "amin.onnx"
    model.write_bytes(b"old")
    monkeypatch.setitem(synth._MODELS, "amin", model)
    old = synth._model_key("amin")
    os.utime(model, (1, 1))
    assert synth._model_key("amin") != old
    assert synth._model_key("amir") == "fa_IR-amir-medium.onnx"  # their saved sentences stay valid
