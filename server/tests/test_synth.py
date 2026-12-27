import json

import numpy as np
import pytest

from podcast import synth
from podcast.synth import SAMPLE_RATE, SENTENCE_PAUSE, TURN_PAUSE, Cache, speak
from podcast.voices import VOICES


class FakeVoice:
    """One second of sound per group; records what was spoken."""

    def __init__(self, spoken):
        self.spoken = spoken
        self.config = type("Config", (), {"length_scale": 1.0})

    def phonemize(self, text):
        return [list(text)]

    def phonemes_to_ids(self, phonemes):
        self.spoken.append("".join(phonemes))
        return []

    def phoneme_ids_to_audio(self, ids, config):
        return np.ones(SAMPLE_RATE, dtype=np.float32)


@pytest.fixture
def spoken(monkeypatch):
    said = []
    monkeypatch.setattr(synth, "_loaded", {v.id: FakeVoice(said) for v in VOICES})
    return said


def test_update_speaks_only_what_changed(tmp_path, spoken):
    cache = Cache(tmp_path / "cache")
    speak("سلام. خوبی؟\nامیر: بله", tmp_path / "a.mp3", cache=cache)
    assert spoken == ["سلام.", "خوبی؟", "بله"]
    spoken.clear()
    speak("سلام. خوبی؟\nامیر: نه", tmp_path / "a.mp3", cache=cache)
    assert spoken == ["نه"]
    spoken.clear()
    speak("سلام.", tmp_path / "a.mp3", speed=1.2, cache=cache)
    assert spoken == ["سلام."]


def test_pause_lengths_and_timeline(tmp_path, spoken):
    seconds = speak("یک. دو.\nامیر: سه [مکث ۲] چهار [مکث ۱]", tmp_path / "a.mp3", timeline=tmp_path / "t")
    assert seconds == pytest.approx(4 + SENTENCE_PAUSE + TURN_PAUSE + 2 + 1, abs=0.01)
    timeline = json.loads((tmp_path / "t").read_text())
    assert [(t["line"], t["text"]) for t in timeline] == [(0, "یک."), (0, "دو."), (1, "سه"), (1, "چهار")]
    assert timeline[3]["start"] - timeline[2]["end"] == pytest.approx(2, abs=0.01)


def test_cache_drops_the_oldest(tmp_path):
    import os
    cache = Cache(tmp_path / "cache", limit=250)
    for age, key in enumerate("cba"):
        cache.put(key, np.zeros(50, dtype=np.int16))
        os.utime(cache.root / key, (100 - age, 100 - age) if key != "a" else (1000, 1000))
    cache.prune()
    assert cache.get("b") is None and cache.get("a") is not None and cache.get("c") is not None


def test_failed_run_keeps_the_old_audio(tmp_path, spoken):
    out = tmp_path / "a.mp3"
    out.write_bytes(b"old")
    with pytest.raises(synth.Cancelled):
        speak("سلام", out, cancelled=lambda: True)
    assert out.read_bytes() == b"old" and not list(tmp_path.glob("*.part"))
