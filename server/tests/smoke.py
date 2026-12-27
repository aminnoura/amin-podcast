"""Creates a real episode in a running container. Usage: smoke.py <container name> [repeats]"""
import array
import io
import json
import math
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import wave

URL, CODE = "http://127.0.0.1:8000", "smoke-test"
SCRIPT = """رضا: سلام، به پادکست ما خوش آمدید. امروز درباره هوش مصنوعی و آینده آن صحبت می‌کنیم.
امیر: سلام رضا. این موضوع مهم را هر روز در خبرهای جهان می‌شنویم و همه درباره آن نظر دارند.
رضا: پدر بزرگ من دیروز گفت آن مرد گل قرمز خرید. سال‌ها پیش، پادشاه این سرزمین مرد و پسر او ملک ایران شد.
امیر: چه داستان جالبی! کتاب‌های قدیمی کتابخانه ملی پر از این قصه‌های شیرین است.
رضا: در سال ۱۴۰۳ حدود 25% از مردم شهر از این کتابخانه بازدید کردند و خاطره خوبی از آن دارند.
"""


def call(path, method="GET", body=None, code=CODE):
    data = body if isinstance(body, bytes) else json.dumps(body).encode() if body else None
    request = urllib.request.Request(URL + path, method=method, data=data,
                                     headers={"X-Access-Code": code, "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
        return json.loads(data) if data and "json" in response.headers.get("content-type", "") else data


def ready():
    for _ in range(60):
        try:
            return call("/api/health")
        except OSError:
            time.sleep(1)
    raise SystemExit("The server did not start.")


def finish(path, limit=900):
    start = time.time()
    while time.time() - start < limit:
        state = call(path)
        if state["status"] == "done":
            return state, time.time() - start
        if state["status"] == "failed":
            raise SystemExit(state["error"])
        time.sleep(1)
    raise SystemExit(f"{path} took more than {limit} s")


def music(seconds=60, rate=44100):
    """A slow chord as a WAV file, to stand in for real music."""
    samples = array.array("h", (int(sum(4000 * math.sin(2 * math.pi * hertz * i / rate) for hertz in (220, 277, 330)))
                                for i in range(seconds * rate)))
    data = io.BytesIO()
    with wave.open(data, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes(samples.tobytes())
    return data.getvalue()


def memory(container):
    peak = subprocess.run(["docker", "exec", container, "cat", "/sys/fs/cgroup/memory.peak"], capture_output=True, text=True)
    return f"peak memory {int(peak.stdout or 0) / 1e6:.0f} MB"


def main(container, repeats=5):
    # Every copy gets its own numbers: a repeated sentence would come from the cache.
    script = SCRIPT + "".join(re.sub(r"([.!])", rf" {i + 20}\1", SCRIPT) for i in range(1, repeats))
    ready()
    assert b"_expo" in call("/"), "web app missing"
    try:
        call("/api/episodes", code="wrong")
        raise SystemExit("A wrong access code was accepted.")
    except urllib.error.HTTPError as error:
        assert error.code == 401
    marked, seconds = finish("/api/diacritize/" + call("/api/diacritize", "POST", {"script": script})["id"])
    assert "کتابخانهٔ ملی" in marked["script"], marked["script"][:300]
    print(f"{len(script.split())} words marked in {seconds:.0f} s")
    made = call("/api/episodes", "POST", {"title": "smoke", "script": marked["script"], "marked": True})
    episode, seconds = finish(f"/api/episodes/{made['id']}")
    print(f"{episode['duration']:.0f} s of audio made in {seconds:.0f} s")
    assert len(call(f"/api/episodes/{made['id']}/audio")) > episode["duration"] * 10_000
    call(f"/api/episodes/{made['id']}", "PUT", {"script": marked["script"].replace("جالبی", "خوبی", 1)})
    _, update_seconds = finish(f"/api/episodes/{made['id']}")
    print(f"one word updated in {update_seconds:.0f} s")
    assert update_seconds < seconds * 0.7, "an update should not speak everything again"
    preview = call("/api/preview", "POST", {"script": "امیر: سَلام"})
    assert len(call(f"/api/previews/{preview['id']}/audio")) > 1000
    print(memory(container))
    track = call("/api/music?name=chord", "POST", music())["id"]
    sound = {"intro": track, "outro": track, "background": track}
    call(f"/api/episodes/{made['id']}", "PUT", {"script": marked["script"], "sound": sound})
    with_music, seconds = finish(f"/api/episodes/{made['id']}")
    print(f"music added to {with_music['duration']:.0f} s of audio in {seconds:.0f} s, {memory(container)}")
    assert with_music["duration"] > episode["duration"] + 40, "the intro and outro are missing"
    subprocess.run(["docker", "restart", container], check=True, capture_output=True)
    ready()
    assert call(f"/api/episodes/{made['id']}")["status"] == "done", "episode lost after restart"
    print("episode kept after a restart")


if __name__ == "__main__":
    main(sys.argv[1], *map(int, sys.argv[2:]))
