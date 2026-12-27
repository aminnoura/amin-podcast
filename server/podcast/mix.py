"""Even loudness, fades and music. Samples are float arrays between -1 and 1."""
import miniaudio
import numpy as np

MUSIC_RATE = 44100
MAX_MUSIC_BYTES = 30_000_000
MAX_MUSIC_SECONDS = 600
SPEECH_LUFS = -18.0
CEILING = 0.89  # leaves room for the small overshoots that MP3 adds
MAX_GAIN = 8.0  # so a nearly silent sound isn't blown up into noise
JINGLE_SECONDS, JINGLE_FADE = 20.0, 2.0
BED_FADE, BED_TAIL = 1.0, 3.0
BED_BELOW_SPEECH = {"soft": 24.0, "medium": 18.0, "strong": 12.0}  # dB


class MusicError(Exception):
    pass


def _biquad(b, a, z):
    return (b[0] + b[1] * z + b[2] * z**2) / (a[0] + a[1] * z + a[2] * z**2)


def _hearing(frequencies: np.ndarray, rate: int) -> np.ndarray:
    """The K-weighting of ITU-R BS.1770: how loud each frequency seems to a listener."""
    z = np.exp(-2j * np.pi * frequencies / rate)
    k, q = np.tan(np.pi * 1681.974450955533 / rate), 0.7071752369554196
    high = 10 ** (3.999843853973347 / 20)
    band = high**0.4996667741545416
    shelf = _biquad(
        (high + band * k / q + k * k, 2 * (k * k - high), high - band * k / q + k * k),
        (1 + k / q + k * k, 2 * (k * k - 1), 1 - k / q + k * k), z)
    k, q = np.tan(np.pi * 38.13547087602444 / rate), 0.5003270373238773
    low_cut = _biquad((1, -2, 1), (1, 2 * (k * k - 1) / (1 + k / q + k * k), (1 - k / q + k * k) / (1 + k / q + k * k)), z)
    return shelf * low_cut


def loudness(mono: np.ndarray, rate: int) -> float | None:
    """Loudness in LUFS, ignoring silent parts. None for silence."""
    if not len(mono):
        return None
    spectrum = np.fft.rfft(mono) * _hearing(np.fft.rfftfreq(len(mono), 1 / rate), rate)
    power = np.concatenate([[0.0], np.cumsum(np.fft.irfft(spectrum, len(mono)) ** 2)])
    size = min(len(mono), int(0.4 * rate))
    starts = np.arange(0, len(mono) - size + 1, max(1, size // 4))
    blocks = (power[starts + size] - power[starts]) / size
    blocks = blocks[blocks > 10 ** ((-70 + 0.691) / 10)]
    if not len(blocks):
        return None
    blocks = blocks[blocks >= blocks.mean() / 10]
    return float(-0.691 + 10 * np.log10(blocks.mean()))


def limit(samples: np.ndarray, rate: int, ceiling: float = CEILING) -> np.ndarray:
    """Turn down only the moments that are too loud, gradually, instead of clipping them."""
    peaks = np.abs(samples) if samples.ndim == 1 else np.abs(samples).max(axis=1)
    if peaks.max(initial=0.0) <= ceiling:
        return samples
    block = max(1, rate // 200)
    count = -(-len(peaks) // block)
    padded = np.zeros(count * block)
    padded[: len(peaks)] = peaks
    needed = np.minimum(1.0, ceiling / np.maximum(padded.reshape(count, block).max(axis=1), 1e-9))
    # Each block also respects its neighbours, so the line drawn between blocks is never too high.
    edge = np.pad(needed, 1, mode="edge")
    held = np.minimum(np.minimum(edge[:-2], edge[1:-1]), edge[2:])
    gain = np.interp(np.arange(len(peaks)), (np.arange(count) + 0.5) * block, held)
    return samples * (gain if samples.ndim == 1 else gain[:, None])


def level(samples: np.ndarray, rate: int, target: float = SPEECH_LUFS) -> np.ndarray:
    """Bring mono or stereo sound to the target loudness."""
    measured = loudness(samples if samples.ndim == 1 else samples.mean(axis=1), rate)
    if measured is None:
        return samples
    return limit(samples * min(10 ** ((target - measured) / 20), MAX_GAIN), rate)


_TAPS = np.arange(-31, 32)
_HALF_BAND = np.sinc(_TAPS / 2) * np.hanning(len(_TAPS) + 2)[1:-1]


def double_rate(mono: np.ndarray) -> np.ndarray:
    """22,050 Hz speech at the 44,100 Hz of the music."""
    spread = np.zeros(len(mono) * 2)
    spread[::2] = mono
    if not mono.any():
        return spread
    return np.convolve(spread, _HALF_BAND)[31 : 31 + len(spread)]


def decode_music(data: bytes) -> np.ndarray:
    """MP3, WAV or FLAC as 16-bit stereo at MUSIC_RATE."""
    chunks, frames = [], 0
    try:
        for chunk in miniaudio.stream_memory(data, nchannels=2, sample_rate=MUSIC_RATE, frames_to_read=MUSIC_RATE):
            chunks.append(np.array(chunk, dtype=np.int16))
            frames += len(chunk) // 2
            # Checked while decoding: a small file can hold many hours.
            if frames > MAX_MUSIC_SECONDS * MUSIC_RATE:
                raise MusicError(f"That music is too long. The limit is {MAX_MUSIC_SECONDS // 60} minutes.")
    except miniaudio.MiniaudioError:
        raise MusicError("That file could not be read. Use an MP3, WAV or FLAC file.") from None
    if frames < MUSIC_RATE:
        raise MusicError("That music is shorter than a second.")
    return np.concatenate(chunks).reshape(-1, 2)


def jingle(music: np.ndarray) -> np.ndarray:
    """Intro or outro: at most JINGLE_SECONDS, as loud as the speech, fading out."""
    cut = music[: int(JINGLE_SECONDS * MUSIC_RATE)].astype(np.float64) / 32768
    cut = level(cut, MUSIC_RATE)
    fade = min(int(JINGLE_FADE * MUSIC_RATE), len(cut) // 3)
    cut = cut.copy()
    cut[-fade:] *= np.linspace(1, 0, fade)[:, None]
    start = MUSIC_RATE // 100  # avoids a click
    cut[:start] *= np.linspace(0, 1, start)[:, None]
    return cut


class Bed:
    """Background music that repeats for as long as needed, fading at each end of the track."""

    def __init__(self, music: np.ndarray, volume: str):
        self._music = music
        self._at = 0
        self._fade = min(int(BED_FADE * MUSIC_RATE), len(music) // 4)
        # The first minute is enough to know how loud it is.
        measured = loudness(music[: 60 * MUSIC_RATE].mean(axis=1) / 32768, MUSIC_RATE)
        target = SPEECH_LUFS - BED_BELOW_SPEECH[volume]
        self._gain = 0.0 if measured is None else min(10 ** ((target - measured) / 20), MAX_GAIN)

    def take(self, count: int) -> np.ndarray:
        where = (self._at + np.arange(count)) % len(self._music)
        self._at += count
        edge = np.minimum(where, len(self._music) - 1 - where)
        gain = np.minimum(1.0, edge / self._fade) * self._gain / 32768
        return self._music[where] * gain[:, None]

    def tail(self) -> np.ndarray:
        """The ending, after the last word."""
        count = int(BED_TAIL * MUSIC_RATE)
        return self.take(count) * np.linspace(1, 0, count)[:, None]
