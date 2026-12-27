import numpy as np
import pytest

from podcast.mix import (BED_BELOW_SPEECH, CEILING, JINGLE_SECONDS, MUSIC_RATE, SPEECH_LUFS, Bed, double_rate, jingle, level,
                         limit, loudness)

RATE = 22050


def tone(level=0.5, seconds=3.0, rate=RATE, hertz=997):
    return level * np.sin(2 * np.pi * hertz * np.arange(int(seconds * rate)) / rate)


def test_loudness_of_the_standard_tone():
    # By definition, a full-scale 997 Hz tone in one channel measures -3.01 LUFS.
    assert loudness(tone(1.0), RATE) == pytest.approx(-3.01, abs=0.1)
    assert loudness(tone(1.0, rate=MUSIC_RATE), MUSIC_RATE) == pytest.approx(-3.01, abs=0.1)
    assert loudness(np.zeros(RATE), RATE) is None and loudness(np.zeros(0), RATE) is None


def test_quiet_and_loud_become_equal():
    levels = [loudness(level(tone(amount), RATE), RATE) for amount in (0.05, 0.3, 0.9)]
    assert levels == pytest.approx([SPEECH_LUFS] * 3, abs=0.2)


def test_limit_never_clips():
    noise = np.random.default_rng(1).normal(0, 0.4, RATE * 2)
    noise[5000] = 9.0
    for samples in (noise, noise[:, None].repeat(2, axis=1)):
        assert np.abs(limit(samples, RATE)).max() <= CEILING + 1e-9
    quiet = tone(0.2)
    assert limit(quiet, RATE) is quiet


def test_double_rate_keeps_the_sound():
    doubled = double_rate(tone())
    wanted = tone(rate=MUSIC_RATE)
    assert len(doubled) == len(wanted)
    assert np.abs(doubled - wanted)[100:-100].max() < 0.01


def music(seconds):
    return (tone(0.4, seconds, MUSIC_RATE)[:, None].repeat(2, axis=1) * 32767).astype(np.int16)


def test_jingle_is_cut_and_fades_out():
    out = jingle(music(40))
    assert len(out) == JINGLE_SECONDS * MUSIC_RATE
    assert np.abs(out[-100:]).max() < 0.01 < np.abs(out[len(out) // 2:][:1000]).max()


@pytest.mark.parametrize("volume", BED_BELOW_SPEECH)
def test_bed_repeats_under_the_speech(volume):
    bed = Bed(music(4), volume)
    out = np.concatenate([bed.take(3 * MUSIC_RATE), bed.take(7 * MUSIC_RATE)])
    middle = out[int(1.5 * MUSIC_RATE): int(2.5 * MUSIC_RATE)].mean(axis=1)
    assert loudness(middle, MUSIC_RATE) == pytest.approx(SPEECH_LUFS - BED_BELOW_SPEECH[volume], abs=0.7)
    assert np.abs(out[4 * MUSIC_RATE - 5: 4 * MUSIC_RATE + 5]).max() < 0.001  # silent where it starts again
    assert np.abs(bed.tail()[-10:]).max() < 0.001
