"""Amin's own voice: VoxCPM2 copies it from one recording. Needs an Apple Silicon Mac, see setup_amin_vox.sh."""
import atexit
import hashlib
import json
import queue
import re
import subprocess
import tempfile
import threading
from pathlib import Path

import numpy as np

from .script import SPOKEN_AND, normalize
from .voices import VOX_PYTHON, Voice

WORKER = Path(__file__).with_name("vox_worker.py")
MODEL_RATE = 48000
MAX_CHARS = 160  # longer sentences are read in parts
START_SECONDS, IDLE_SECONDS = 300, 600


class _Worker:
    """One model process. It starts when first needed and stops when idle, to free about 7 GB of memory."""

    def __init__(self):
        self._lock = threading.Lock()
        self._process: subprocess.Popen | None = None
        self._replies: queue.Queue = queue.Queue()
        self._idle: threading.Timer | None = None
        self._jobs = 0

    def _start(self) -> None:
        self._replies = queue.Queue()
        self._process = subprocess.Popen([str(VOX_PYTHON), "-P", str(WORKER)], stdin=subprocess.PIPE,
                                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")

        def read(stream, replies):
            for line in stream:
                replies.put(json.loads(line))
            replies.put({"error": "The voice process ended."})

        threading.Thread(target=read, args=(self._process.stdout, self._replies), daemon=True).start()
        self._answer("ready", START_SECONDS)

    def _answer(self, key: str, seconds: float) -> None:
        try:
            answer = self._replies.get(timeout=seconds)
        except queue.Empty:
            answer = {"error": "The voice took too long."}
        if not answer.get(key):
            self._stop()
            raise RuntimeError(f"Amin's voice failed: {answer.get('error')}")

    def _stop(self) -> None:
        process, self._process = self._process, None
        if process:
            process.kill()
            process.wait()

    def stop(self) -> None:
        with self._lock:
            self._stop()

    def _stop_if_idle(self, jobs: int) -> None:
        with self._lock:
            if self._jobs == jobs:
                self._stop()

    def run(self, job: dict, seconds: float) -> None:
        with self._lock:
            if self._idle:
                self._idle.cancel()
            if self._process is None or self._process.poll() is not None:
                self._start()
            try:
                self._process.stdin.write(json.dumps(job) + "\n")
                self._process.stdin.flush()
            except OSError:
                self._stop()
                raise RuntimeError("Amin's voice stopped.") from None
            self._answer("ok", seconds)
            self._jobs += 1
            self._idle = threading.Timer(IDLE_SECONDS, self._stop_if_idle, (self._jobs,))
            self._idle.daemon = True
            self._idle.start()


_worker = _Worker()
atexit.register(_worker.stop)


def split_long(text: str) -> list[str]:
    """Parts of at most MAX_CHARS, cut after a comma if there is one and between words if not."""
    parts = []
    while len(text) > MAX_CHARS:
        head = text[: MAX_CHARS + 1]
        commas = [m.end() for m in re.finditer(r"[،,؛;:](?=\s)", head) if m.end() >= MAX_CHARS // 4]
        cut = commas[-1] if commas else head.rfind(" ")
        if cut <= 0:
            cut = MAX_CHARS
        parts.append(text[:cut].strip())
        text = text[cut:].strip()
    return [*parts, text] if text else parts


def resample(samples: np.ndarray, rate: int) -> np.ndarray:
    """From MODEL_RATE down to `rate`, without the frequencies it can't hold."""
    count = round(len(samples) * rate / MODEL_RATE)
    padded = np.pad(samples, (0, -len(samples) % MODEL_RATE))  # whole seconds, so both lengths are exact
    size = len(padded) * rate // MODEL_RATE
    return np.fft.irfft(np.fft.rfft(padded)[: size // 2 + 1], size)[:count] * size / len(padded)


def trim(samples: np.ndarray, rate: int) -> np.ndarray:
    """Cut the silence at both ends, keeping a twentieth of a second."""
    loud = np.flatnonzero(np.abs(samples) > 0.01 * np.abs(samples).max(initial=0))
    if not len(loud):
        return samples
    keep = rate // 20
    return samples[max(0, loud[0] - keep) : loud[-1] + keep]


def stretch(samples: np.ndarray, speed: float, rate: int) -> np.ndarray:
    """Change the speed but not the pitch: overlapping pieces, each placed where it continues the last one best."""
    size, search = rate // 25 * 2, rate // 100
    step = size // 2
    if abs(speed - 1) < 0.01 or len(samples) < 2 * size:
        return samples
    window = np.hanning(size + 1)[:-1]
    padded = np.pad(samples, (search, size + step + 2 * search))
    count = int(len(samples) / speed / step) + 1
    out = np.zeros(count * step + size)
    at = search
    for i in range(count):
        if i:
            target = padded[at + step : at + step + size]
            middle = min(search + int(i * step * speed), len(padded) - size - search)
            near = padded[middle - search : middle + search + size]
            power = np.cumsum(np.pad(near**2, (1, 0)))
            match = np.correlate(near, target, "valid") / np.sqrt(power[size:] - power[:-size] + 1e-9)
            at = min(middle - search + int(match.argmax()), len(padded) - size - step)
        out[i * step : i * step + size] += padded[at : at + size] * window
    return out[: int(len(samples) / speed)]


def say(voice: Voice, text: str, speed: float, rate: int, cache=None) -> np.ndarray:
    """One sentence as samples between -1 and 1. The text is read as written, without eSpeak's spelling."""
    wav = voice.path / "reference.wav"
    transcript = (voice.path / "reference.txt").read_text(encoding="utf-8").strip()
    # Each mark changes the whole reading. This spelling gave the readings that Amin liked best.
    transcript = transcript.replace("ه\u0654", "ه").replace("ۀ", "ه")
    recording = hashlib.sha256(wav.read_bytes()).hexdigest()
    parts = []
    for part in split_long(normalize(text).replace(SPOKEN_AND, " و ")):
        key = hashlib.sha256(json.dumps(["amin_vox", 1, rate, recording, transcript, part]).encode()).hexdigest()
        samples = cache.get(key) if cache else None
        if samples is None:
            longest = 4 + len(part) / 5  # seconds; ends a reading that runs on
            with tempfile.TemporaryDirectory() as folder:
                out = Path(folder) / "speech"
                _worker.run({"text": part, "wav": str(wav.resolve()), "transcript": transcript, "out": str(out),
                             "max_tokens": int(longest * 6.25)}, 60 + longest * 15)
                sound = np.frombuffer(out.read_bytes(), dtype=np.int16) / 32768
            samples = (np.clip(trim(resample(sound, rate), rate), -1, 1) * 32767).astype(np.int16)
            if cache:
                cache.put(key, samples)
        if parts:
            parts.append(np.zeros(rate // 5))
        parts.append(stretch(samples / 32768, speed, rate))
    return np.concatenate(parts) if parts else np.zeros(0)
