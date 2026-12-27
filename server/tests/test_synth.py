import json

import numpy as np
import pytest
from mutagen.id3 import ID3

from podcast import synth
from podcast.mix import BED_TAIL, MUSIC_RATE
from podcast.sound import Sound
from podcast.synth import CHAPTER_PAUSE, SAMPLE_RATE, SENTENCE_PAUSE, TURN_PAUSE, Cache, speak
from podcast.voices import VOICES


class FakeVoice:
    """One second of sound per group; records what was spoken."""

    def __init__(self, spoken):
        self.spoken = spoken
        self.config = type("Config", (), {"length_scale": 1.0})
        self.used = []

    def phonemize(self, text):
        return [list(text)]

    def phonemes_to_ids(self, phonemes):
        self.spoken.append("".join(phonemes))
        return []

    def phoneme_ids_to_audio(self, ids, config):
        self.used.append(config)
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
    timeline = json.loads((tmp_path / "t").read_text())["sentences"]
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


def test_style_and_host_speed(tmp_path, spoken):
    sound = Sound(style="lively", hosts=[{"name": "امیر", "voice": "amir", "speed": 0.8}])
    speak("امیر: سلام", tmp_path / "a.mp3", speed=1.25, sound=sound)
    [config] = synth._loaded["amir"].used
    assert (config.noise_scale, config.noise_w_scale) == (0.667, 0.8)
    assert config.length_scale == pytest.approx(1.05)


def test_music_moves_the_timeline(tmp_path, spoken, monkeypatch):
    music = np.tile((np.sin(np.arange(5 * MUSIC_RATE) / 20) * 9000).astype(np.int16)[:, None], (1, 2))
    monkeypatch.setattr(synth, "decode_music", lambda data: music)
    (tmp_path / "music").write_bytes(b"x")
    ids = {name: "a" * 32 for name in ("intro", "outro", "background")}
    seconds = speak("سلام", tmp_path / "a.mp3", timeline=tmp_path / "t", sound=Sound(**ids), find_music=lambda _: tmp_path / "music")
    [line] = json.loads((tmp_path / "t").read_text())["sentences"]
    assert (line["start"], line["end"]) == (5, 6)
    assert seconds == pytest.approx(5 + 1 + BED_TAIL + 5, abs=0.01)


def test_chapters_are_saved_in_the_mp3(tmp_path, spoken):
    out = tmp_path / "a.mp3"
    seconds = speak("# آغاز\nسلام\n# پایان\nبله\n# بدون متن", out, timeline=tmp_path / "t")
    second = 1 + CHAPTER_PAUSE
    assert json.loads((tmp_path / "t").read_text())["chapters"] == [
        {"title": "آغاز", "start": 0}, {"title": "پایان", "start": pytest.approx(second, abs=0.01)}]
    tags = ID3(out)
    chapters = sorted(tags.getall("CHAP"), key=lambda c: c.start_time)
    assert [str(c.sub_frames["TIT2"]) for c in chapters] == ["آغاز", "پایان"]
    assert chapters[1].end_time == pytest.approx(seconds * 1000, abs=2)
    assert tags.getall("CTOC")[0].child_element_ids == ["chp0", "chp1"]
