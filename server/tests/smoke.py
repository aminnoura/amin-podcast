"""Creates a real episode in a running container. Usage: smoke.py <container name> [repeats]"""
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

URL, CODE = "http://127.0.0.1:8000", "smoke-test"
SCRIPT = """رضا: سلام، به پادکست ما خوش آمدید. امروز درباره هوش مصنوعی و آینده آن صحبت می‌کنیم.
امیر: سلام رضا. این موضوع مهم را هر روز در خبرهای جهان می‌شنویم و همه درباره آن نظر دارند.
رضا: پدر بزرگ من دیروز گفت آن مرد گل قرمز خرید. سال‌ها پیش، پادشاه این سرزمین مرد و پسر او ملک ایران شد.
امیر: چه داستان جالبی! کتاب‌های قدیمی کتابخانه ملی پر از این قصه‌های شیرین است.
رضا: در سال ۱۴۰۳ حدود 25% از مردم شهر از این کتابخانه بازدید کردند و خاطره خوبی از آن دارند.
"""


def call(path, method="GET", body=None, code=CODE):
    request = urllib.request.Request(URL + path, method=method, data=json.dumps(body).encode() if body else None,
                                     headers={"X-Access-Code": code, "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=20) as response:
        data = response.read()
        return json.loads(data) if "json" in response.headers.get("content-type", "") else data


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


container = sys.argv[1]
# Every copy gets its own numbers: a repeated sentence would come from the cache.
script = SCRIPT + "".join(re.sub(r"([.!])", rf" {i + 20}\1", SCRIPT) for i in range(1, int(sys.argv[2] if len(sys.argv) > 2 else 5)))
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
peak = subprocess.run(["docker", "exec", container, "cat", "/sys/fs/cgroup/memory.peak"], capture_output=True, text=True)
print(f"peak memory {int(peak.stdout or 0) / 1e6:.0f} MB")
subprocess.run(["docker", "restart", container], check=True, capture_output=True)
ready()
assert call(f"/api/episodes/{made['id']}")["status"] == "done", "episode lost after restart"
print("episode kept after a restart")
