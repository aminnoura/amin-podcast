"""Speak a script with Piper and write it as MP3."""
from collections.abc import Callable
from pathlib import Path

import lameenc
import numpy as np
import onnxruntime
from piper_tts import PiperVoice, SynthesisConfig

from . import espeak
from .script import join_and, normalize, turns
from .voices import THREADS, VOICES

SAMPLE_RATE = 22050
SENTENCE_PAUSE, TURN_PAUSE = 0.45, 0.8  # seconds
_MODELS = {v.id: v.path for v in VOICES}
_loaded: dict[str, PiperVoice] = {}


class Cancelled(Exception):
    pass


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


def _silence(seconds: float) -> bytes:
    return np.zeros(int(seconds * SAMPLE_RATE), dtype=np.int16).tobytes()


def speak(script: str, out: Path, speed: float = 1.0,
          progress: Callable[[float], None] = lambda _: None,
          cancelled: Callable[[], bool] = lambda: False) -> float:
    """Returns the length in seconds. `out` appears only once the file is complete."""
    lines = turns(normalize(script))
    total = sum(len(text) for _, text in lines)
    if not total:
        raise ValueError("The script has nothing to read.")
    encoder = lameenc.Encoder()
    encoder.set_bit_rate(96)
    encoder.set_in_sample_rate(SAMPLE_RATE)
    encoder.set_channels(1)
    encoder.set_quality(3)
    encoder.silence()
    partial = out.with_suffix(".part")
    samples = done = 0
    try:
        with partial.open("wb") as file:
            def write(pcm: bytes) -> None:
                nonlocal samples
                samples += len(pcm) // 2
                file.write(encoder.encode(pcm))

            for index, (voice_id, text) in enumerate(lines):
                if index:
                    write(_silence(TURN_PAUSE))
                voice = _voice(voice_id)
                with espeak.LOCK:
                    sentences = [s for s in voice.phonemize(join_and(text)) if s]
                # length_scale is inverse speed; other settings come from the voice.
                config = SynthesisConfig(length_scale=voice.config.length_scale / speed)
                for number, phonemes in enumerate(sentences):
                    if cancelled():
                        raise Cancelled
                    if number:
                        write(_silence(SENTENCE_PAUSE))
                    audio = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(phonemes), config)
                    peak = float(np.max(np.abs(audio))) or 1.0
                    write((audio / max(peak, 1e-8) * 0.9 * 32767).astype(np.int16).tobytes())
                    progress((done + len(text) * (number + 1) / len(sentences)) / total)
                done += len(text)
            file.write(encoder.flush())
        partial.replace(out)
    finally:
        partial.unlink(missing_ok=True)
    return samples / SAMPLE_RATE
