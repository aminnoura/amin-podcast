"""Add vowel marks (اعراب) and ezafe to Persian text.

A language model reads each sentence and predicts its pronunciation. That is aligned
with the letters to find where marks could go, and eSpeak then decides which of them
are needed: we keep the fewest marks that make the voice say the predicted sounds.
"""
import re
from collections.abc import Callable
from functools import lru_cache
from itertools import combinations

from .espeak import simplify, sounds
from .phrasing import add_commas
from .script import DEFAULT_CAST, MARKS, PAUSE, Cast, normalize, parse_lines, strip_marks
from .voices import THREADS, needs_marks

FATHA, DAMMA, KASRA, HAMZA = "\u064e", "\u064f", "\u0650", "\u0654"
ZWNJ = "\u200c"
_SHORT = {"a": FATHA, "e": KASRA, "o": DAMMA}
_CONSONANTS = {
    "ب": "b", "پ": "p", "ت": "t", "ث": "s", "ج": "j", "چ": "C", "ح": "h", "خ": "x", "د": "d", "ذ": "z",
    "ر": "r", "ز": "z", "ژ": "Z", "س": "s", "ش": "S", "ص": "s", "ض": "z", "ط": "t", "ظ": "z", "غ": "q",
    "ف": "f", "ق": "q", "ک": "k", "گ": "g", "ل": "l", "م": "m", "ن": "n",
}
# (sounds, cost, can a short vowel follow)
_OTHER = {
    "ا": (("A", 0, False), ("?A", 0, False), ("?", 0.1, True), ("", 0.4, False), ("a", 0.6, False)),
    "آ": (("?A", 0, False), ("A", 0, False)),
    "و": (("v", 0, True), ("vv", 0, True), ("u", 0, False), ("ow", 0.1, False), ("ou", 0.1, False), ("o", 0.1, False), ("", 0.5, False)),
    "ی": (("i", 0, False), ("y", 0, True), ("iy", 0.1, True), ("yy", 0.1, True), ("iyy", 0.1, True), ("A", 0.3, False), ("", 0.6, False)),
    "ه": (("h", 0, True), ("hh", 0, True), ("e", 0.05, False), ("a", 0.2, False), ("", 0.4, False)),
    "ع": (("?", 0, True), ("", 0.3, True)),
    ZWNJ: (("", 0, False),),
}
for _c in "ئؤأإء":
    _OTHER[_c] = (("?", 0, True), ("", 0.3, True), ("y", 0.2, True))

# "kon-" (do) is often predicted as the rare "kan-" (dig): کنم، کنی، بکند، نکنید
_DO_VERB = re.compile("[بن]?کن(م|ی|د|یم|ید|ند)?")

_WORD = re.compile(rf"[\u0621-\u063a\u0641-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc{ZWNJ}{MARKS}]+|[A-Za-z][A-Za-z0-9'’-]*")
_SENTENCE = re.compile(r"[^.!?؟؛;:…]+[.!?؟؛;:…]*\s*")
MAX_WORDS = 40  # per model call; longer sentences are split


def align_word(word: str, phones: str) -> tuple[float, dict[int, str]] | None:
    """Match letters to predicted sounds. Returns cost and {letter index: vowel mark}."""
    n, m = len(word), len(phones)

    @lru_cache(maxsize=None)
    def solve(i: int, j: int):
        if i == n:
            return (0.0, ()) if j == m else None
        letter = word[i]
        if letter in MARKS:
            return solve(i + 1, j)
        if letter in _CONSONANTS:
            c = _CONSONANTS[letter]
            options = ((c, 0, True), (c + c, 0, True))
        else:
            options = _OTHER.get(letter, ())
        # Tanvin: اً is read "an".
        if letter == "ا" and i + 1 < n and word[i + 1] == "\u064b":
            options = (("an", 0, False), *options)
        best = None
        for text, cost, vowel_ok in options:
            if not phones.startswith(text, j):
                continue
            end = j + len(text)
            tries = [(end, None)]
            if vowel_ok and end < m and phones[end] in _SHORT:
                tries.append((end + 1, _SHORT[phones[end]]))
            for k, mark in tries:
                rest = solve(i + 1, k)
                if rest is None:
                    continue
                total = cost + rest[0]
                if best is None or total < best[0]:
                    best = (total, (((i, mark),) if mark else ()) + rest[1])
        return best

    result = solve(0, 0)
    return None if result is None else (result[0], dict(result[1]))


def _split_ezafe(token: str) -> tuple[str, str]:
    for tail in ("-ye", "-e"):
        if token.endswith(tail):
            return token[: -len(tail)], tail[1:]
    return token, ""


def _match(word: str, token: str) -> tuple[float, dict[int, str], str, str] | None:
    """Align one word with one token; also handles صدای, whose final ی *is* the ezafe."""
    phones, ezafe = _split_ezafe(token)
    phones = phones.replace("-", "")
    if _DO_VERB.fullmatch(word):
        phones = phones.replace("kan", "kon", 1)
    options = []
    found = align_word(word, phones)
    if found:
        options.append((found[0], found[1], ezafe, phones))
    bare = strip_marks(word)
    if ezafe == "ye" and bare.endswith("ی"):
        found = align_word(word, phones + "y")
        if found:
            options.append((found[0], found[1], "e", phones + "y"))
    # The model sometimes writes the link twice: "darbAreye-ye" for درباره.
    if bare.endswith("ه") and phones.endswith("eye"):
        found = align_word(word, phones[:-2])
        if found:
            options.append((found[0], found[1], "ye", phones[:-2]))
    return min(options, key=lambda o: o[0]) if options else None


def pair_words(words: list[str], tokens: list[str]) -> list[tuple[dict[int, str], str, str] | None]:
    """Line words up with predicted tokens; the model sometimes joins or splits words."""
    n, m = len(words), len(tokens)
    INF = float("inf")
    best = [[INF] * (m + 1) for _ in range(n + 1)]
    back: list[list] = [[None] * (m + 1) for _ in range(n + 1)]
    best[0][0] = 0.0

    def relax(i, j, cost, step):
        if cost < best[i][j]:
            best[i][j], back[i][j] = cost, step

    for i in range(n + 1):
        for j in range(m + 1):
            here = best[i][j]
            if here == INF:
                continue
            if j < m:  # a token nobody claims
                relax(i, j + 1, here + 3, (i, j, None))
            if i < n:
                latin = words[i][0].isascii()
                relax(i + 1, j, here + (0.5 if latin else 3), (i, j, None))
                for size in (1, 2, 3):
                    if j + size > m:
                        break
                    if latin:
                        relax(i + 1, j + size, here + 0.2, (i, j, None))
                        continue
                    token = "".join(tokens[j : j + size])
                    found = _match(words[i], token)
                    if found:
                        relax(i + 1, j + size, here + found[0] + 0.3 * (size - 1), (i, j, found[1:]))
    result: list = [None] * n
    i, j = n, m
    while i or j:
        pi, pj, value = back[i][j]
        if pi < i:
            result[pi] = value
        i, j = pi, pj
    return result


def _distance(a: str, b: str) -> float:
    """Edit distance; an unwanted lengthened vowel counts for less than a wrong one."""
    weight = lambda c: 0.3 if c == ":" else 1.0
    row = [0.0]
    for c in b:
        row.append(row[-1] + weight(c))
    for x in a:
        new = [row[0] + weight(x)]
        for k, y in enumerate(b, 1):
            swap = 0 if x == y else max(weight(x), weight(y))
            new.append(min(row[k] + weight(x), new[-1] + weight(y), row[k - 1] + swap))
        row = new
    return row[-1]


def _insert(word: str, marks: dict[int, str]) -> str:
    return "".join(c + marks.get(i, "") for i, c in enumerate(word))


def add_ezafe(word: str, ezafe: str) -> str:
    if not ezafe or word[-1] in KASRA + HAMZA:
        return word
    if ezafe == "ye" and strip_marks(word).endswith("ه"):
        return word + HAMZA  # خانهٔ
    if ezafe == "ye" and strip_marks(word)[-1] in "او":
        return word  # needs a written ی; never change the user's letters
    return word + KASRA


def mark_word(word: str, marks: dict[int, str], ezafe: str, phones: str) -> str:
    if any(c in MARKS for c in word):
        return add_ezafe(word, ezafe)  # the user's own marks win
    target = simplify(phones)
    places = sorted(marks.items())
    if len(places) > 6:
        subsets = [(), *((p,) for p in places), tuple(places)]
    else:
        subsets = [s for size in range(len(places) + 1) for s in combinations(places, size)]
    # Fewest marks first, so min() prefers the lightest one among equals.
    best = min(subsets, key=lambda s: _distance(sounds(_insert(word, dict(s))), target))
    return add_ezafe(_insert(word, dict(best)), ezafe)


def _chunks(text: str) -> list[str]:
    """Sentences, with very long ones cut at commas or spaces."""
    out = []
    for sentence in _SENTENCE.findall(text) or [text]:
        while len(words := list(_WORD.finditer(sentence))) > MAX_WORDS:
            cut = words[MAX_WORDS].start()
            comma = max(sentence.rfind(c, words[MAX_WORDS // 2].start(), cut) for c in "،,")
            cut = comma + 1 if comma > 0 else cut
            out.append(sentence[:cut])
            sentence = sentence[cut:]
        out.append(sentence)
    return out


class Diacritizer:
    def __init__(self, predict: Callable[[str], str]):
        self._predict = predict

    def mark_sentence(self, sentence: str, dictionary: dict[str, str]) -> str:
        found = list(_WORD.finditer(sentence))
        if not any(not m.group()[0].isascii() for m in found):
            return sentence
        words = [m.group() for m in found]
        fixed = [dictionary.get(w, w) for w in words]
        parts, last = [], 0
        for match, word in zip(found, fixed):
            parts += [sentence[last : match.start()], word]
            last = match.end()
        # Quotation marks and brackets confuse the model about which words belong together.
        prompt = re.sub(r"[«»“”\"()\[\]]", "", "".join(parts) + sentence[last:])
        pairs = pair_words(fixed, self._predict(prompt.strip()).split())
        out, last = [], 0
        for match, word, pair in zip(found, fixed, pairs):
            out += [sentence[last : match.start()], mark_word(word, *pair) if pair else word]
            last = match.end()
        return "".join(out) + sentence[last:]

    def mark_script(self, script: str, dictionary: dict[str, str] | None = None,
                    progress: Callable[[float], None] = lambda _: None, cast: Cast = DEFAULT_CAST) -> str:
        def split(text: str) -> list[str]:
            parts = PAUSE.split(text)
            return [c for i, part in enumerate(parts) if part for c in ([part] if i % 2 else _chunks(add_commas(part)))]

        lines = [(line.label, split(line.text) if needs_marks(line.voice_id) else [], line.text) for line in parse_lines(normalize(script), cast)]
        total = sum(len(chunks) for _, chunks, _ in lines)
        done, out = 0, []
        for label, chunks, text in lines:
            marked = []
            for chunk in chunks:
                is_pause = PAUSE.fullmatch(chunk)
                marked.append(chunk if is_pause else self.mark_sentence(chunk, dictionary or {}))
                done += 1
                progress(done / total)
            out.append(label + ("".join(marked) if chunks else text))
        return "\n".join(out)


def load_model(path, threads: int = THREADS) -> Callable[[str], str]:
    from llama_cpp import Llama

    model = Llama(str(path), n_ctx=1024, n_threads=threads, n_threads_batch=threads, n_gpu_layers=0, verbose=False)
    prompt = "Convert this Persian sentence to phonemes (Repr. 1 with -e/-ye ezafe):\n{}\nPhonemes:"

    def predict(sentence: str) -> str:
        reply = model(prompt.format(sentence), max_tokens=400, temperature=0.0, stop=["\n"])
        return reply["choices"][0]["text"].strip()

    return predict
