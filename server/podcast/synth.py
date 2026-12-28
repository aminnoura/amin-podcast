"""Speak a script with Piper and write it as MP3."""
import hashlib
import json
import threading
from collections.abc import Callable
from pathlib import Path

import lameenc
import numpy as np
import onnxruntime
from piper_tts import PiperVoice, SynthesisConfig

from . import espeak, vox
from .chapters import write_chapters
from .mix import MUSIC_RATE, Bed, decode_music, double_rate, jingle, level, limit
from .script import Chapter, Pause, Speech, items, join_and, normalize
from .sound import Sound
from .voices import THREADS, VOICES

SAMPLE_RATE = 22050
SENTENCE_PAUSE, TURN_PAUSE, CHAPTER_PAUSE = 0.45, 0.8, 1.5  # seconds
CACHE_BYTES = 1_000_000_000
# How much the voice varies, how much its rhythm varies, and how much slower it is.
STYLES = {"calm": (0.5, 0.333, 1.0), "lively": (0.667, 0.8, 1.05)}
_MODELS = {v.id: v.path for v in VOICES if not v.is_vox}
_PRIVATE = {v.id for v in VOICES if v.is_private}
_VOX = {v.id: v for v in VOICES if v.is_vox}
_loaded: dict[str, PiperVoice] = {}
# Held for one sentence at a time, so a preview can slip in while an episode is being made.
_SPEAKING = threading.Lock()


class Cancelled(Exception):
    pass


class Cache:
    """Spoken sentences as raw samples, so an edit only speaks what changed."""

    def __init__(self, root: Path, limit: int = CACHE_BYTES):
        self.root, self.limit = root, limit
        root.mkdir(parents=True, exist_ok=True)

    def get(self, key: str) -> np.ndarray | None:
        path = self.root / key
        try:
            samples = np.frombuffer(path.read_bytes(), dtype=np.int16)
            path.touch()
            return samples
        except (FileNotFoundError, ValueError):
            return None

    def put(self, key: str, samples: np.ndarray) -> None:
        temp = self.root / f"{key}.{threading.get_ident()}"
        temp.write_bytes(samples.tobytes())
        temp.replace(self.root / key)

    def prune(self) -> None:
        files = []
        for path in self.root.iterdir():
            try:
                stat = path.stat()
            except FileNotFoundError:
                continue
            files.append((stat.st_mtime, stat.st_size, path))
        total = sum(size for _, size, _ in files)
        for _, size, path in sorted(files, key=lambda f: f[0]):
            if total <= self.limit:
                break
            path.unlink(missing_ok=True)
            total -= size


def _voice(voice_id: str) -> PiperVoice:
    if voice_id not in _loaded:
        voice = PiperVoice.load(_MODELS[voice_id])
        # Piper has no thread setting, so reopen its model with one.
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = THREADS
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        voice.session = onnxruntime.InferenceSession(str(_MODELS[voice_id]), options, providers=["CPUExecutionProvider"])
        _loaded[voice_id] = voice
    return _loaded[voice_id]


def _model_key(voice_id: str) -> str:
    """Names the model in the cache. A private model can be replaced, so its date counts too."""
    path = _MODELS[voice_id]
    return f"{path.name}:{path.stat().st_mtime_ns}" if voice_id in _PRIVATE else path.name


def _synthesize(voice: PiperVoice, phonemes: list[str], config: SynthesisConfig) -> np.ndarray:
    audio = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(phonemes), config)
    peak = max(float(np.max(np.abs(audio), initial=0.0)), 1e-8)
    return (audio / peak * 0.9 * 32767).astype(np.int16)


def say(voice_id: str, text: str, speed: float, cache: Cache | None = None, style: str = "calm") -> np.ndarray:
    """One sentence as samples between -1 and 1."""
    noise, rhythm, slower = STYLES[style]
    speed = min(max(speed, 0.5), 2.0)
    if voice_id in _VOX:  # slow, so it has its own lock
        return vox.say(_VOX[voice_id], text, speed, SAMPLE_RATE, cache)
    with _SPEAKING:
        voice = _voice(voice_id)
        with espeak.LOCK:
            groups = [g for g in voice.phonemize(join_and(normalize(text))) if g]
        # length_scale is inverse speed.
        config = SynthesisConfig(length_scale=round(voice.config.length_scale * slower / speed, 4),
                                 noise_scale=noise, noise_w_scale=rhythm)
        parts = []
        for phonemes in groups:
            settings = [_model_key(voice_id), phonemes, config.length_scale, noise, rhythm]
            key = hashlib.sha256(json.dumps(settings).encode()).hexdigest()
            samples = cache.get(key) if cache else None
            if samples is None:
                samples = _synthesize(voice, phonemes, config)
                if cache:
                    cache.put(key, samples)
            if parts:
                parts.append(np.zeros(int(SENTENCE_PAUSE * SAMPLE_RATE), dtype=np.int16))
            parts.append(samples)
    return np.concatenate(parts) / 32768 if parts else np.zeros(0)


class _Output:
    """Encodes speech as it is made, with music around and under it if there is any."""

    def __init__(self, file, sound: Sound, find_music: Callable[[str], Path]):
        def load(music_id: str | None) -> np.ndarray | None:
            return decode_music(find_music(music_id).read_bytes()) if music_id else None

        self._file = file
        self._stereo = bool(sound.music())
        self._outro = sound.outro and jingle(load(sound.outro))
        self._bed = Bed(load(sound.background), sound.background_volume) if sound.background else None
        self.rate = MUSIC_RATE if self._stereo else SAMPLE_RATE
        self.frames = 0
        self._encoder = lameenc.Encoder()
        self._encoder.set_bit_rate(128 if self._stereo else 96)
        self._encoder.set_in_sample_rate(self.rate)
        self._encoder.set_channels(2 if self._stereo else 1)
        self._encoder.set_quality(5 if self._stereo else 3)
        self._encoder.silence()
        if sound.intro:
            self._write(jingle(load(sound.intro)))

    @property
    def seconds(self) -> float:
        return self.frames / self.rate

    def _write(self, samples: np.ndarray) -> None:
        self.frames += len(samples)
        whole = (np.clip(samples, -1, 1) * 32767).astype(np.int16)
        self._file.write(self._encoder.encode(whole.tobytes()))

    def speech(self, mono: np.ndarray) -> None:
        if not self._stereo:
            return self._write(mono)
        samples = np.repeat(double_rate(mono)[:, None], 2, axis=1)
        if self._bed:
            samples = limit(samples + self._bed.take(len(samples)), self.rate)
        self._write(samples)

    def silence(self, seconds: float) -> None:
        self.speech(np.zeros(int(seconds * SAMPLE_RATE)))

    def finish(self) -> None:
        if self._bed:
            self._write(self._bed.tail())
        if self._outro is not None:
            self._write(self._outro)
        self._file.write(self._encoder.flush())


def _no_music(music_id: str) -> Path:
    raise ValueError("No music here.")


def speak(script: str, out: Path, speed: float = 1.0,
          progress: Callable[[float], None] = lambda _: None,
          cancelled: Callable[[], bool] = lambda: False,
          cache: Cache | None = None, timeline: Path | None = None,
          sound: Sound | None = None, find_music: Callable[[str], Path] = _no_music) -> float:
    """Returns the length in seconds. `out` appears only once the file is complete."""
    sound = sound or Sound()
    parts = items(script, sound.cast())
    total = sum(len(p.text) for p in parts if isinstance(p, Speech))
    if not total:
        raise ValueError("The script has nothing to read.")
    partial = out.with_suffix(".part")
    done = 0
    spoken: list[dict] = []
    placed: float | None = None  # a pause from the script replaces the automatic one
    chapters: list[dict] = []
    starting: list[str] = []  # chapters that begin with the next sentence
    try:
        with partial.open("wb") as file:
            output = _Output(file, sound, find_music)
            for part in parts:
                if cancelled():
                    raise Cancelled
                if isinstance(part, Pause):
                    placed = (placed or 0.0) + part.seconds
                    continue
                if isinstance(part, Chapter):
                    starting.append(part.title)
                    continue
                if placed is not None:
                    output.silence(placed)
                elif spoken:
                    same_line = spoken[-1]["line"] == part.line
                    output.silence(CHAPTER_PAUSE if starting else SENTENCE_PAUSE if same_line else TURN_PAUSE)
                placed = None
                start = output.seconds
                # A chapter before the first sentence also covers the intro.
                chapters += [{"title": title, "start": round(start, 3) if spoken else 0.0} for title in starting]
                starting = []
                samples = say(part.voice_id, part.text, speed * part.speed, cache, sound.style)
                output.speech(level(samples, SAMPLE_RATE))
                spoken.append({"line": part.line, "text": part.text, "start": round(start, 3),
                               "end": round(output.seconds, 3)})
                done += len(part.text)
                progress(done / total)
            if placed:
                output.silence(placed)
            output.finish()
        write_chapters(partial, chapters, output.seconds)
        partial.replace(out)
        if timeline:
            timeline.write_text(json.dumps({"sentences": spoken, "chapters": chapters}, ensure_ascii=False), encoding="utf-8")
    finally:
        partial.unlink(missing_ok=True)
        if cache:
            cache.prune()
    return output.seconds
