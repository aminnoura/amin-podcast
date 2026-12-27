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

from . import espeak
from .script import Pause, items, join_and, normalize
from .voices import THREADS, VOICES

SAMPLE_RATE = 22050
SENTENCE_PAUSE, TURN_PAUSE = 0.45, 0.8  # seconds
CACHE_BYTES = 1_000_000_000
_MODELS = {v.id: v.path for v in VOICES}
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


def _synthesize(voice: PiperVoice, phonemes: list[str], length_scale: float) -> np.ndarray:
    audio = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(phonemes), SynthesisConfig(length_scale=length_scale))
    peak = max(float(np.max(np.abs(audio), initial=0.0)), 1e-8)
    return (audio / peak * 0.9 * 32767).astype(np.int16)


def say(voice_id: str, text: str, speed: float, cache: Cache | None = None) -> np.ndarray:
    """One sentence as samples."""
    with _SPEAKING:
        voice = _voice(voice_id)
        with espeak.LOCK:
            groups = [g for g in voice.phonemize(join_and(normalize(text))) if g]
        # length_scale is inverse speed; other settings come from the voice.
        length_scale = voice.config.length_scale / speed
        parts = []
        for phonemes in groups:
            key = hashlib.sha256(json.dumps([_MODELS[voice_id].name, phonemes, round(length_scale, 4)]).encode()).hexdigest()
            samples = cache.get(key) if cache else None
            if samples is None:
                samples = _synthesize(voice, phonemes, length_scale)
                if cache:
                    cache.put(key, samples)
            if parts:
                parts.append(np.zeros(int(SENTENCE_PAUSE * SAMPLE_RATE), dtype=np.int16))
            parts.append(samples)
    return np.concatenate(parts) if parts else np.zeros(0, dtype=np.int16)


def speak(script: str, out: Path, speed: float = 1.0,
          progress: Callable[[float], None] = lambda _: None,
          cancelled: Callable[[], bool] = lambda: False,
          cache: Cache | None = None, timeline: Path | None = None) -> float:
    """Returns the length in seconds. `out` appears only once the file is complete."""
    parts = items(script)
    total = sum(len(p.text) for p in parts if not isinstance(p, Pause))
    if not total:
        raise ValueError("The script has nothing to read.")
    encoder = lameenc.Encoder()
    encoder.set_bit_rate(96)
    encoder.set_in_sample_rate(SAMPLE_RATE)
    encoder.set_channels(1)
    encoder.set_quality(3)
    encoder.silence()
    partial = out.with_suffix(".part")
    position = done = 0
    spoken: list[dict] = []
    placed: float | None = None  # a pause from the script replaces the automatic one
    try:
        with partial.open("wb") as file:
            def write(samples: np.ndarray) -> None:
                nonlocal position
                position += len(samples)
                file.write(encoder.encode(samples.tobytes()))

            def silence(seconds: float) -> None:
                write(np.zeros(int(seconds * SAMPLE_RATE), dtype=np.int16))

            for part in parts:
                if cancelled():
                    raise Cancelled
                if isinstance(part, Pause):
                    placed = (placed or 0.0) + part.seconds
                    continue
                if placed is not None:
                    silence(placed)
                elif spoken:
                    silence(SENTENCE_PAUSE if spoken[-1]["line"] == part.line else TURN_PAUSE)
                placed = None
                start = position
                write(say(part.voice_id, part.text, speed, cache))
                spoken.append({"line": part.line, "text": part.text, "start": round(start / SAMPLE_RATE, 3),
                               "end": round(position / SAMPLE_RATE, 3)})
                done += len(part.text)
                progress(done / total)
            if placed:
                silence(placed)
            file.write(encoder.flush())
        partial.replace(out)
        if timeline:
            timeline.write_text(json.dumps(spoken, ensure_ascii=False), encoding="utf-8")
    finally:
        partial.unlink(missing_ok=True)
        if cache:
            cache.prune()
    return position / SAMPLE_RATE
