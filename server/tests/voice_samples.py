"""Saves the same text in every voice and style. Usage: voice_samples.py <folder>, with a server running."""
import sys
from pathlib import Path

from smoke import call, finish, ready

TEXT = """سلام، به پادکست ما خوش آمدید. امروز درباره تاریخ ایران و شعر فارسی صحبت می‌کنیم.
آیا می‌دانید چرا داستان‌های قدیمی هنوز برای ما جذاب هستند؟ چه سوال خوبی!
کتاب‌های قدیمی کتابخانه ملی پر از این قصه‌های شیرین است."""


def save(name, script, sound):
    made = call("/api/episodes", "POST", {"title": name, "script": script, "marked": True, "sound": sound})
    episode, _ = finish(f"/api/episodes/{made['id']}")
    (folder / f"{name}.mp3").write_bytes(call(f"/api/episodes/{made['id']}/audio"))
    call(f"/api/episodes/{made['id']}", "DELETE")
    print(f"{name}: {episode['duration']:.0f} s")


folder = Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
ready()
text = finish("/api/diacritize/" + call("/api/diacritize", "POST", {"script": TEXT})["id"])[0]["script"]
voices = call("/api/voices")
for voice in voices:
    for style in ("calm", "lively"):
        save(f"{voice['id']}-{style}", f"{voice['scriptName']}: {text}", {"style": style})
save("all-hosts", "\n".join(f"{v['scriptName']}: {line}" for line in text.split("\n") for v in voices), {})
