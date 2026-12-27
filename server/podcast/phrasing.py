"""Commas where a speaker would breathe. Piper only pauses at punctuation."""
import re

from .script import strip_marks

_FINITE = set(
    "است نیست هست بود نبود بودم بودی بودند بودیم شد نشد شدم شدند شدیم شود نشود شوند شده‌است کرد نکرد کردم کردند کردیم کند "
    "نکند کنم کنی کنیم کنید کنند داد نداد دادم دادند دهد دهند داشت نداشت داشتم داشتند دارد ندارد دارم دارند داریم گفت گفتم گفتند "
    "رفت رفتم رفتند آمد آمدم آمدند گرفت گرفتند خورد زد زدند ماند ماندند رسید رسیدند باشد نباشد باشند باشم باشیم گذاشت".split()
)
# After a finite verb these start a new clause.
_STARTERS = set("و یا تا اما ولی که چون زیرا اگر وقتی بلکه پس".split())
_GAP = re.compile(r"(\S+)( )(?=(\S+))")
_PUNCTUATION = re.compile(r"[،,.!?؟؛;:…]")
MIN_WORDS = 4  # on both sides, so short phrases are left whole


def _is_finite(word: str) -> bool:
    word = strip_marks(word).strip("«»\"()")
    return word in _FINITE or word.startswith(("می‌", "نمی‌"))


def add_commas(text: str) -> str:
    out, last = [], 0
    since = 0  # words since the last pause
    for match in _GAP.finditer(text):
        word, following = match.group(1), strip_marks(match.group(3))
        since = 0 if _PUNCTUATION.search(word) else since + 1
        if since < MIN_WORDS or following not in _STARTERS or not _is_finite(word):
            continue
        ahead = _PUNCTUATION.split(text[match.end():], maxsplit=1)[0]
        if len(ahead.split()) >= MIN_WORDS:
            out += [text[last : match.end(1)], "،"]
            last, since = match.end(1), 0
    return "".join(out) + text[last:]
