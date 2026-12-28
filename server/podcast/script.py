"""Text clean-up and splitting a script into speaker turns."""
import re
from dataclasses import dataclass

from .voices import DEFAULT_VOICE, VOICES

MARKS = "\u064b\u064c\u064d\u064e\u064f\u0650\u0651\u0652\u0654\u0670"
_MARKS_RE = re.compile(f"[{MARKS}]")
_CHARS = str.maketrans(
    {"ي": "ی", "ى": "ی", "ك": "ک", "ة": "ه", "ۀ": "ه\u0654", "ـ": None, "\u200f": None, "\u200e": None, "\ufeff": None}
    | {c: str(i) for i, c in enumerate("۰۱۲۳۴۵۶۷۸۹")}
    | {c: str(i) for i, c in enumerate("٠١٢٣٤٥٦٧٨٩")}
)

_ONES = "صفر یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده سیزده چهارده پانزده شانزده هفده هجده نوزده".split()
_TENS = "_ _ بیست سی چهل پنجاه شصت هفتاد هشتاد نود".split()
_HUNDREDS = "_ صد دویست سیصد چهارصد پانصد ششصد هفتصد هشتصد نهصد".split()
_SCALES = ("", "هزار", "میلیون", "میلیارد", "تریلیون")


# وُ is read "o" and joined to the word before it: hezar-o sisad, not hezar va sisad.
SPOKEN_AND = " و\u064f "
_JOINED_AND = re.compile("([بپتثجچحخدذرزژسشصضطظعغفقکگلمن]|اه) و\u064f (?=\\S)")


def join_and(text: str) -> str:
    """Spelling for eSpeak only: هزار وُ سیصد becomes هزارُ سیصد."""
    return _JOINED_AND.sub("\\1\u064f ", text)


def strip_marks(text: str) -> str:
    return _MARKS_RE.sub("", text)


def _under_thousand(n: int) -> str:
    parts = []
    if n >= 100:
        parts.append(_HUNDREDS[n // 100])
        n %= 100
    if n >= 20:
        parts.append(_TENS[n // 10])
        n %= 10
    if n:
        parts.append(_ONES[n])
    return SPOKEN_AND.join(parts)


def number_to_words(n: int) -> str:
    if n == 0:
        return _ONES[0]
    parts = []
    scale = 0
    while n:
        n, group = divmod(n, 1000)
        if group:
            words = _under_thousand(group)
            if scale == 1 and group == 1:
                words = _SCALES[1]  # 1000 is "hezar", not "yek hezar"
            elif scale:
                words += " " + _SCALES[scale]
            parts.append(words)
        scale += 1
    return SPOKEN_AND.join(reversed(parts))


def _expand_number(match: re.Match) -> str:
    whole, fraction, percent = match.group(1), match.group(2), match.group(3)
    digits = re.sub("[,٬]", "", whole)
    # Phone numbers and codes: long, or written with a leading zero.
    if len(digits) > 15 or (len(digits) > 1 and digits[0] == "0"):
        words = " ".join(_ONES[int(d)] for d in digits)
    else:
        words = number_to_words(int(digits))
    if fraction:
        words += " ممیز " + " ".join(_ONES[int(d)] for d in fraction)
    return words + (" درصد" if percent else "")


# Digits glued to Latin letters (MP3, GPT4) are left for the English reader.
_NUMBER = re.compile(r"(?<![A-Za-z\d])(\d{1,3}(?:[,٬]\d{3})+|\d+)(?:[.٫](\d+))?(\s?[%٪])?(?![A-Za-z\d])")


# [مکث ۲] or [pause 2]: a silence of that many seconds.
PAUSE = re.compile(r"(\[\s*(?:مکث|pause)\s*[\d.٫/]*\s*\])", re.IGNORECASE)
MAX_PAUSE = 10.0
# "# عنوان" on a line of its own starts a chapter. It is shown, not read aloud.
CHAPTER = re.compile(r"\s*#+\s*([^\s#].*?)\s*$")


def pause_seconds(tag: str) -> float:
    number = re.search(r"\d*\.?\d+", tag.translate(_CHARS).replace("٫", ".").replace("/", "."))
    return min(float(number.group()), MAX_PAUSE) if number else 1.0


def normalize(text: str) -> str:
    def line(raw: str) -> str:
        if CHAPTER.match(raw):  # a title is shown as it was written
            return raw.strip()
        parts = PAUSE.split(raw)
        parts[::2] = [_NUMBER.sub(_expand_number, part.translate(_CHARS)) for part in parts[::2]]
        return re.sub(r"[ \t]+", " ", "".join(parts)).strip()

    return "\n".join(line(raw) for raw in text.replace("\r\n", "\n").split("\n")).strip()


@dataclass(frozen=True)
class Host:
    voice_id: str
    speed: float = 1.0


Cast = dict[str, Host]  # by host_key
DEFAULT_CAST: Cast = {alias: Host(voice.id) for voice in VOICES if voice.available for alias in voice.aliases}
_LABEL = re.compile(r"^\s*([^:：\[\]]{1,60}?)\s*[:：]\s*")


def host_key(name: str) -> str:
    """How a host name is compared: without marks, extra spaces, case or Arabic letter forms."""
    return " ".join(strip_marks(name.translate(_CHARS)).lower().split())


@dataclass(frozen=True)
class Line:
    voice_id: str
    label: str  # the "name: " prefix or the whole chapter line, exactly as written, or ""
    text: str
    speed: float = 1.0
    chapter: str = ""


def parse_lines(script: str, cast: Cast = DEFAULT_CAST) -> list[Line]:
    """One entry per script line. Lines without a known host name keep the current host."""
    host = cast[DEFAULT_VOICE.aliases[0]]
    lines = []
    for raw in script.split("\n"):
        chapter = CHAPTER.match(raw)
        if chapter:
            lines.append(Line(host.voice_id, raw, "", host.speed, chapter.group(1)))
            continue
        label = ""
        match = _LABEL.match(raw)
        if match:
            named = cast.get(host_key(match.group(1)))
            if named:
                host, label, raw = named, match.group(0), raw[match.end():]
        lines.append(Line(host.voice_id, label, raw, host.speed))
    return lines


@dataclass(frozen=True)
class Speech:
    line: int
    voice_id: str
    text: str  # one sentence, exactly as in the script
    speed: float = 1.0


@dataclass(frozen=True)
class Pause:
    seconds: float


@dataclass(frozen=True)
class Chapter:
    title: str


_SENTENCE = re.compile(r".+?(?:[.!?؟…]+[»\")]*(?=\s)|$)")


def items(script: str, cast: Cast = DEFAULT_CAST) -> list[Speech | Pause | Chapter]:
    """What to play, in order: sentences, placed pauses and the starts of chapters."""
    out: list[Speech | Pause | Chapter] = []
    for number, line in enumerate(parse_lines(script, cast)):
        if line.chapter:
            out.append(Chapter(line.chapter))
        for part in PAUSE.split(line.text):
            if PAUSE.fullmatch(part):
                out.append(Pause(pause_seconds(part)))
                continue
            for sentence in _SENTENCE.findall(part):
                if re.search(r"\w", sentence):
                    out.append(Speech(number, line.voice_id, sentence.strip(), line.speed))
    return out


def has_speech(script: str, cast: Cast = DEFAULT_CAST) -> bool:
    return any(isinstance(item, Speech) for item in items(script, cast))
