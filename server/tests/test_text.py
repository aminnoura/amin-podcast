import pytest

from podcast.diacritize import Diacritizer
from podcast.espeak import sounds
from podcast.phrasing import add_commas
from podcast.sound import Sound
from podcast.script import Chapter, Pause, Speech, has_speech, items, join_and, normalize, number_to_words, strip_marks

# Sentence -> what the pronunciation model answered, so tests don't need the 400 MB model.
ANSWERS = {
    "این کتاب جدید دوست من است": "?in ketAb-e jadid dust-e man ?ast",
    "او دیروز مرد": "?u diruz mord",
    "آن مرد گل قرمز خرید": "?An mard gol-e qermez xarid",
    "درباره هوش مصنوعی": "darbAreye-ye huS-e masnu?i",
    "صدای خوب": "sedA-ye xub",
    "خانه بزرگ": "xAne-ye bozorg",
    "خانه علی": "xAne-ye ?ali",
    "ما از Google استفاده می‌کنیم": "mA ?az gugle ?estefAde mikonim",
}


def mark(text, dictionary=None, answers=ANSWERS):
    return Diacritizer(lambda s: answers[strip_marks(s)]).mark_script(text, dictionary)


@pytest.mark.parametrize("text,expected", [
    ("این کتاب جدید دوست من است", "این کتابِ جدید دوستِ من است"),
    ("او دیروز مرد", "او دیروز مُرد"),
    ("آن مرد گل قرمز خرید", "آن مرد گلِ قرمز خرید"),
    ("درباره هوش مصنوعی", "دربارهٔ هوشِ مصنوعی"),
    ("خانه بزرگ", "خانهٔ بزرگ"),
])
def test_marks(text, expected):
    assert mark(text) == expected


@pytest.mark.parametrize("text", ANSWERS)
def test_only_marks_are_added(text):
    assert strip_marks(mark(text)) == text


def test_espeak_follows_the_marks():
    assert sounds("مرد") == "mard" and sounds("مُرد") == "mord"
    assert sounds("کتابِ") == "ketAbe"


def test_typed_marks_win():
    assert mark("خانه عَلی").endswith("عَلی")
    assert "گِلِ" in mark("آن مرد گِل قرمز خرید")


def test_dictionary_is_applied_with_ezafe():
    assert "گِلِ" in mark("آن مرد گل قرمز خرید", {"گل": "گِل"})


def test_unusable_prediction_leaves_text_alone():
    assert mark("خانه بزرگ", answers={"خانه بزرگ": "zzz qqq"}) == "خانه بزرگ"


def turns(script):
    return [(i.voice_id, i.text) for i in items(script) if isinstance(i, Speech)]


def test_turns():
    script = "سلام\nامیر: خوبی؟\nادامه حرف\n\nReza: بله\nنکته: مهم"
    assert turns(script) == [
        ("reza_ibrahim", "سلام"), ("amir", "خوبی؟"), ("amir", "ادامه حرف"),
        ("reza_ibrahim", "بله"), ("reza_ibrahim", "نکته: مهم"),
    ]
    assert turns("اَمیر: سلام") == [("amir", "سلام")]


def test_normalize():
    assert normalize("كتاب علي") == "کتاب علی"
    assert normalize("۲۵٪") == "بیست وُ پنج درصد"
    assert normalize("سال ۱۴۰۳") == "سال هزار وُ چهارصد وُ سه"
    assert normalize("1,250,000") == "یک میلیون وُ دویست وُ پنجاه هزار"
    assert normalize("3.5") == "سه ممیز پنج"
    assert normalize("0912") == "صفر نه یک دو"
    assert normalize("MP3") == "MP3"
    assert number_to_words(0) == "صفر"


def test_doubled_sounds_keep_their_ezafe():
    assert mark("قوه مجریه", answers={"قوه مجریه": "qovve-ye mojriyye"}).startswith("قوهٔ")


def test_do_verb_is_not_dig():
    assert "کَنی" not in mark("تهدید کنی", answers={"تهدید کنی": "tahdid kani"})


def test_spoken_and():
    assert join_and("هزار وُ سیصد") == "هزارُ سیصد"
    assert join_and("ما وُ شما") == "ما وُ شما"


@pytest.mark.parametrize("text,expected", [
    ("او کم کاری زیاد می‌کرد یا وعده توخالی به مردم می‌داد", "او کم کاری زیاد می‌کرد، یا وعده توخالی به مردم می‌داد"),
    ("کتاب و دفتر من روی میز است", "کتاب و دفتر من روی میز است"),
    ("آمد و رفت", "آمد و رفت"),
])
def test_commas_between_clauses(text, expected):
    assert add_commas(text) == expected


def test_pauses():
    script = "رضا: سلام [مکث ۲] خوبی؟ بله.\n[pause 1.5]\nامیر: [مکث ۹۹] سلام"
    got = [i.seconds if isinstance(i, Pause) else i.text for i in items(script)]
    assert got == ["سلام", 2.0, "خوبی؟", "بله.", 1.5, 10.0, "سلام"]
    assert normalize("سال ۵ [مکث ۲]") == "سال پنج [مکث ۲]"


def test_short_pauses():
    for tag in ("[مکث ۰٫۳]", "[مکث ۰/۳]", "[مکث 0.3]", "[pause .3]"):
        assert [p.seconds for p in items(f"سلام {tag} خوبی؟") if isinstance(p, Pause)] == [0.3], tag


def test_pauses_survive_marking():
    assert mark("خانه بزرگ [مکث ۲] خانه بزرگ") == "خانهٔ بزرگ [مکث ۲] خانهٔ بزرگ"


def test_own_host_names():
    cast = Sound(hosts=[{"name": "دکتر سارا", "voice": "ganji", "speed": 0.9}, {"name": "رضا", "voice": "reza_ibrahim", "speed": 1.2}]).cast()
    got = items("دکتر  سارا: سلام\nReza: بله\nامیر: نه", cast)
    assert [(i.voice_id, i.speed) for i in got] == [("ganji", 0.9), ("reza_ibrahim", 1.2), ("amir", 1.0)]
    marked = Diacritizer(lambda s: "salAm").mark_script("دکتر سارا: سلام", cast=cast)
    assert marked.startswith("دکتر سارا: ") and items(marked, cast)[0].voice_id == "ganji"


def test_two_word_built_in_host():
    assert turns("گنجی ادبی: سلام\nگنجی: سلام") == [("ganji_adabi", "سلام"), ("ganji", "سلام")]


def test_chapters_are_not_read_or_changed():
    script = "# فصل ۱: خانه بزرگ\nامیر: خانه بزرگ\n#\n## پایان"
    assert [i for i in items(script) if not isinstance(i, Speech)] == [Chapter("فصل ۱: خانه بزرگ"), Chapter("پایان")]
    assert turns(script) == [("amir", "خانه بزرگ")]
    assert mark(script).split("\n")[:2] == ["# فصل ۱: خانه بزرگ", "امیر: خانهٔ بزرگ"]
    assert not has_speech("# فقط عنوان")
