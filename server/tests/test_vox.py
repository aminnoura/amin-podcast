import json
import sys

import numpy as np
import pytest

from podcast import synth, vox
from podcast.diacritize import Diacritizer
from podcast.main import lines_to_mark
from podcast.script import Host
from podcast.sound import Sound
from podcast.synth import SAMPLE_RATE, Cache, speak
from podcast.voices import VOICES, VOX_ID

AMIN = Sound(hosts=[{"name": "امین", "voice": VOX_ID}])
FAKE_WORKER = """
import json, sys
import numpy as np
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    job = json.loads(line)
    if "خطا" in job["text"]:
        print(json.dumps({"ok": False, "error": "no"}), flush=True)
    elif "پایان" in job["text"]:
        sys.exit()
    else:
        (np.sin(np.arange(48000) / 30) * 9000).astype(np.int16).tofile(job["out"])
        with open(LOG, "a", encoding="utf-8") as log:
            log.write(json.dumps(job) + "\\n")
        print(json.dumps({"ok": True}), flush=True)
"""


@pytest.fixture
def jobs(tmp_path, monkeypatch):
    """A worker that writes one second of sound; returns what it was asked."""
    folder, log, script = tmp_path / "amin_vox", tmp_path / "log", tmp_path / "worker.py"
    folder.mkdir()
    (folder / "reference.wav").write_bytes(b"recording")
    (folder / "reference.txt").write_text("پرده\u0654 ضخیم\n", encoding="utf-8")
    script.write_text(FAKE_WORKER.replace("LOG", repr(str(log))), encoding="utf-8")
    worker = vox._Worker()
    monkeypatch.setattr("podcast.voices.MODELS_DIR", tmp_path)
    monkeypatch.setattr(vox, "VOX_PYTHON", sys.executable)
    monkeypatch.setattr(vox, "WORKER", script)
    monkeypatch.setattr(vox, "_worker", worker)
    yield lambda: [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines()] if log.exists() else []
    worker.stop()


def test_speaks_and_reuses_what_was_said(tmp_path, jobs):
    cache = Cache(tmp_path / "cache")
    seconds = speak("امین: سلام. ۲۵ نفر", tmp_path / "a.mp3", cache=cache, sound=AMIN)
    assert seconds == pytest.approx(2 + synth.SENTENCE_PAUSE, abs=0.02)
    assert [j["text"] for j in jobs()] == ["سلام.", "بیست و پنج نفر"]
    assert jobs()[0]["transcript"] == "پرده ضخیم"
    faster = speak("امین: سلام. ۲۵ نفر", tmp_path / "a.mp3", 1.25, cache=cache, sound=AMIN)
    assert len(jobs()) == 2 and faster == pytest.approx(2 / 1.25 + synth.SENTENCE_PAUSE, abs=0.05)


def test_recovers_after_an_error(tmp_path, jobs):
    for bad in ("خطا", "پایان"):
        with pytest.raises(RuntimeError):
            speak(f"امین: {bad}", tmp_path / "a.mp3", sound=AMIN)
        assert speak("امین: سلام", tmp_path / "a.mp3", sound=AMIN) > 0.9


def test_long_sentences_are_split_between_words():
    text = " ".join(["کلمه"] * 30 + ["آخر،"] + ["دیگر"] * 60)
    parts = vox.split_long(text)
    assert " ".join(parts) == text and max(map(len, parts)) <= vox.MAX_CHARS and parts[0].endswith("آخر،")
    assert vox.split_long("سلام") == ["سلام"]


@pytest.mark.parametrize("speed", [0.7, 1.25, 1.5])
def test_speed_keeps_the_pitch(speed):
    tone = np.sin(2 * np.pi * 200 * np.arange(2 * SAMPLE_RATE) / SAMPLE_RATE)
    out = vox.stretch(tone, speed, SAMPLE_RATE)
    assert len(out) == int(len(tone) / speed)
    assert np.abs(np.fft.rfft(out)).argmax() * SAMPLE_RATE / len(out) == pytest.approx(200, abs=2)
    middle = out[SAMPLE_RATE // 5 : -SAMPLE_RATE // 5]
    assert np.sqrt((middle**2).mean()) == pytest.approx(0.707, abs=0.03)


def test_resampling_keeps_the_sound():
    at = lambda rate: np.sin(2 * np.pi * 440 * np.arange(int(1.3 * rate)) / rate)
    out = vox.resample(at(vox.MODEL_RATE), SAMPLE_RATE)
    assert len(out) == int(1.3 * SAMPLE_RATE) and np.abs(out - at(SAMPLE_RATE))[200:-200].max() < 0.02


def test_no_marks_are_added_to_amins_lines():
    cast = AMIN.cast()
    marked = Diacritizer(lambda s: "salAm").mark_script("امین: سلام [مکث ۲] سلام\nرضا: سلام", cast=cast)
    assert marked.split("\n")[0] == "امین: سلام [مکث ۲] سلام"
    assert lines_to_mark([], "امین: سلام\nسلام\nرضا: سلام", cast) == [2]


def test_only_offered_where_it_is_installed(monkeypatch, tmp_path):
    voice = next(v for v in VOICES if v.id == VOX_ID)
    monkeypatch.setattr("podcast.voices.MODELS_DIR", tmp_path)
    assert not voice.available and all(v.available for v in VOICES if not v.is_vox and not v.is_private)
    assert AMIN.cast()["امین"] == Host(VOX_ID)  # an old episode can still be opened
