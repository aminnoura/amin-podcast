"""Access to the eSpeak phonemizer bundled with Piper: exactly what the voices will hear."""
import re
import threading
from functools import lru_cache

from piper_tts.phonemize_espeak import EspeakPhonemizer

# eSpeak keeps global state, so marking and speaking must not use it at the same time.
LOCK = threading.Lock()
_phonemizer: EspeakPhonemizer | None = None

_IPA = {"dʒ": "j", "tʃ": "C", "ʃ": "S", "ʒ": "Z", "ɑ": "A", "ɒ": "A", "æ": "a", "ɛ": "e", "ɪ": "i", "ɔ": "o",
        "ʊ": "u", "ɡ": "g", "ɣ": "q", "ɢ": "q", "χ": "x", "ɾ": "r", "ɹ": "r", "j": "y"}
_IPA_RE = re.compile("|".join(sorted(map(re.escape, _IPA), key=len, reverse=True)))


@lru_cache(maxsize=50_000)
def sounds(word: str) -> str:
    """eSpeak's reading in the pronunciation model's alphabet (a e o A i u, ':' = lengthened)."""
    global _phonemizer
    with LOCK:
        if _phonemizer is None:
            _phonemizer = EspeakPhonemizer()
        ipa = "".join(p for sentence in _phonemizer.phonemize("fa", word) for p in sentence)
    text = _IPA_RE.sub(lambda m: _IPA[m.group()], ipa)
    return simplify(text.replace("ː", ":"))


def simplify(phones: str) -> str:
    """Drop stress, glottal stops and doubled letters, which don't affect which vowel is read."""
    phones = re.sub(r"[^a-zA-Z:]", "", phones)
    return re.sub(r"([^:])\1+", r"\1", phones)
