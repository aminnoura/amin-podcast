import hashlib
import json
import time

import pytest
from fastapi.testclient import TestClient

from podcast import main
from podcast.store import Store
from podcast.voices import join_parts

CODE = {"X-Access-Code": "secret"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    def fake_speak(script, out, *args, **kwargs):
        if "خطا" in script:
            raise RuntimeError
        out.write_bytes(b"0123456789")
        return 1.0

    monkeypatch.setattr(main, "speak", fake_speak)
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<html>app</html>")
    app = main.create_app(tmp_path / "data", "secret", web, predict=lambda s: "salAm")
    with TestClient(app) as c:
        yield c


def wait(client, url):
    for _ in range(100):
        body = client.get(url, headers=CODE).json()
        if body["status"] in ("done", "failed"):
            return body
        time.sleep(0.02)
    raise AssertionError("timed out")


@pytest.mark.parametrize("method,url", [
    ("get", "/api/voices"), ("get", "/api/episodes"), ("post", "/api/episodes"), ("post", "/api/diacritize"),
    ("get", "/api/dictionary"), ("put", "/api/dictionary"), ("delete", "/api/episodes/x"),
    ("put", "/api/voices/amin/amin.onnx.part00"),
])
def test_access_code_required(client, method, url):
    assert getattr(client, method)(url).status_code == 401
    assert client.request(method, url, headers={"X-Access-Code": "رمز".encode()}).status_code == 401


def test_episode_life(client):
    made = client.post("/api/episodes", json={"title": "یک", "script": "سلام"}, headers=CODE)
    assert made.status_code == 202
    url = f"/api/episodes/{made.json()['id']}"
    done = wait(client, url)
    assert done["status"] == "done" and done["marked"]
    part = client.get(url + "/audio", headers={"Range": "bytes=2-4"})
    assert part.status_code == 206 and part.content == b"234"
    assert "attachment" in client.get(url + "/audio?download=true").headers["content-disposition"]
    assert client.delete(url, headers=CODE).status_code == 204
    assert client.get(url + "/audio").status_code == 404


def test_same_request_makes_one_episode(client):
    body = {"title": "یک", "script": "سلام", "request_id": "a1"}
    first, again = (client.post("/api/episodes", json=body, headers=CODE).json() for _ in range(2))
    assert first["id"] == again["id"]
    wait(client, f"/api/episodes/{first['id']}")
    copy = client.post(f"/api/episodes/{first['id']}/duplicate", headers=CODE).json()
    client.delete(f"/api/episodes/{first['id']}", headers=CODE)
    assert client.post("/api/episodes", json=body, headers=CODE).json()["id"] not in (first["id"], copy["id"])
    for _ in range(2):  # without an id, every request counts
        client.post("/api/episodes", json={"script": "سلام"}, headers=CODE)
    assert len(client.get("/api/episodes", headers=CODE).json()) == 4


def test_failure_and_retry(client):
    made = client.post("/api/episodes", json={"script": "خطا", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    assert wait(client, url)["status"] == "failed"
    assert client.get(url + "/audio").status_code == 404
    assert client.post(url + "/retry", headers=CODE).status_code == 202


def test_marking_and_dictionary(client):
    assert client.put("/api/dictionary", json={"marked": "سَلام"}, headers=CODE).json() == {"سلام": "سَلام"}
    assert client.put("/api/dictionary", json={"marked": "سلام"}, headers=CODE).status_code == 422
    job = client.post("/api/diacritize", json={"script": "سلام"}, headers=CODE).json()
    assert wait(client, f"/api/diacritize/{job['id']}")["script"] == "سَلام"
    assert client.delete("/api/dictionary/سلام", headers=CODE).json() == {}


def test_bad_input(client):
    assert client.post("/api/episodes", json={"script": " \n "}, headers=CODE).status_code == 422
    assert client.post("/api/episodes", json={"script": "آ" * 20_001}, headers=CODE).status_code == 422
    assert client.get("/api/episodes/..%2f..%2fetc", headers=CODE).status_code == 404


def test_web_routes(client):
    assert "app" in client.get("/episode/abc").text
    assert client.get("/api/nothing").json()


def test_interrupted_episode_is_failed(tmp_path):
    made = Store(tmp_path).create("t", "سلام", 1, True)
    assert Store(tmp_path).get(made["id"])["status"] == "failed"


def test_edit_remakes_audio_and_marks_only_new_lines(client):
    client.put("/api/dictionary", json={"marked": "سَلام"}, headers=CODE)
    made = client.post("/api/episodes", json={"script": "کتابِ من\nدوستِ من", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    # Removing a mark is a correction and must stay; the new line gets marks.
    edited = client.put(url, json={"script": "کتاب من\nدوستِ من\nسلام"}, headers=CODE)
    assert edited.status_code == 202 and edited.json()["revision"] == 1
    done = wait(client, url)
    assert done["status"] == "done" and done["script"] == "کتاب من\nدوستِ من\nسَلام"
    assert client.get(url + "/audio?v=1").status_code == 200


def test_edit_needs_a_finished_episode_and_text(client):
    made = client.post("/api/episodes", json={"script": "سلام", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    assert client.put(url, json={"script": "  \n"}, headers=CODE).status_code == 422
    assert client.put(url, json={"script": "سلام"}).status_code == 401
    assert client.put("/api/episodes/" + "0" * 32, json={"script": "سلام"}, headers=CODE).status_code == 404
    assert client.get(url, headers=CODE).json()["status"] == "done"


def test_marks_can_be_skipped(client):
    client.put("/api/dictionary", json={"marked": "سَلام"}, headers=CODE)
    made = client.post("/api/episodes", json={"script": "سلام", "auto_marks": False}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    assert wait(client, url)["script"] == "سلام"
    client.put(url, json={"script": "سلام\nسلام دوست"}, headers=CODE)
    assert wait(client, url)["script"] == "سلام\nسلام دوست"


def test_versions_can_be_restored(client):
    made = client.post("/api/episodes", json={"script": "کتابِ من", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    for script in ["دوستِ من", "کتابِ من"]:
        client.put(url, json={"script": script}, headers=CODE)
        wait(client, url)
    assert [v["script"] for v in client.get(url + "/versions", headers=CODE).json()] == ["دوستِ من", "کتابِ من"]
    for i in range(12):
        client.put(url, json={"script": f"متنِ {'الف' * (i + 1)}"}, headers=CODE)
        wait(client, url)
    assert len(client.get(url + "/versions", headers=CODE).json()) == 10
    assert client.get(url + "/versions").status_code == 401


def test_restoring_unmarked_text_does_not_mark_it(client):
    client.put("/api/dictionary", json={"marked": "سَلام"}, headers=CODE)
    made = client.post("/api/episodes", json={"script": "سلام", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    for script in ["دوستِ من", "سلام"]:
        client.put(url, json={"script": script}, headers=CODE)
        assert wait(client, url)["script"] == script


def test_only_new_words_are_marked():
    old = ["رضا: سلام دوست\nکتابِ من"]
    assert main.lines_to_mark(old, "امیر: سلام [مکث ۲] دوست\nکتاب من\nرضا: خانه\n[مکث ۲]") == [2]


def test_preview(client):
    made = client.post("/api/preview", json={"script": "امیر: سلام"}, headers=CODE)
    assert made.status_code == 200
    assert client.get(f"/api/previews/{made.json()['id']}/audio").content == b"0123456789"
    assert client.post("/api/preview", json={"script": "سلام"}).status_code == 401
    assert client.post("/api/preview", json={"script": "[مکث ۲]"}, headers=CODE).status_code == 422
    assert client.get("/api/previews/" + "0" * 32 + "/audio").status_code == 404


def test_import(client):
    assert client.post("/api/import", content="رضا: سلام".encode(), headers=CODE).json() == {"script": "رضا: سلام"}
    assert client.post("/api/import", content=b"x").status_code == 401
    assert client.post("/api/import", content=b"a" * 5_000_001, headers=CODE).status_code == 413
    assert client.post("/api/import", content=b"a" * 20_001, headers=CODE).status_code == 422


def test_episode_from_before_this_version_still_opens(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "speak", lambda *args, **kwargs: 1.0)
    store = Store(tmp_path)
    old = {"id": "a" * 32, "title": "t", "script": "سلام", "speed": 1.0, "marked": True, "status": "done",
           "progress": 1.0, "duration": 1.0, "error": None, "created": 1.0}
    (tmp_path / "episodes" / f"{old['id']}.json").write_text(json.dumps(old))
    store.audio(old["id"]).write_bytes(b"x")
    with TestClient(main.create_app(tmp_path, "secret", predict=lambda s: "salAm")) as c:
        assert len(c.get("/api/episodes", headers=CODE).json()) == 1
        assert c.get(f"/api/episodes/{old['id']}/versions", headers=CODE).json() == []
        assert c.put(f"/api/episodes/{old['id']}", json={"script": "سلام دوست"}, headers=CODE).json()["revision"] == 1
        wait(c, f"/api/episodes/{old['id']}")  # or the job would outlive the fake speech


def tone(seconds=2):
    import io
    import wave

    import numpy as np
    data = io.BytesIO()
    with wave.open(data, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(44100)
        wave_form = np.sin(2 * np.pi * 440 * np.arange(int(seconds * 44100)) / 44100)
        file.writeframes((wave_form * 8000).astype(np.int16).tobytes())
    return data.getvalue()


def test_music(client):
    track = client.post("/api/music?name=intro.wav", content=tone(), headers=CODE)
    assert track.status_code == 201 and track.json()["seconds"] == pytest.approx(2, abs=0.1)
    music_id = track.json()["id"]
    assert [t["name"] for t in client.get("/api/music", headers=CODE).json()] == ["intro.wav"]
    made = client.post("/api/episodes", json={"script": "سلام", "marked": True, "sound": {"intro": music_id}}, headers=CODE)
    url = f"/api/episodes/{made.json()['id']}"
    wait(client, url)
    assert client.delete(f"/api/music/{music_id}", headers=CODE).status_code == 409
    client.put(url, json={"script": "سلام", "sound": {}}, headers=CODE)
    assert wait(client, url)["sound"]["intro"] is None
    assert client.delete(f"/api/music/{music_id}", headers=CODE).status_code == 204
    gone = client.put(url, json={"script": "سلام", "sound": {"intro": music_id}}, headers=CODE)
    assert gone.status_code == 422 and client.get(url, headers=CODE).json()["status"] == "done"


def test_bad_music_is_refused(client):
    assert client.post("/api/music?name=a", content=tone()).status_code == 401
    assert client.post("/api/music?name=a", content=b"not music", headers=CODE).status_code == 422
    assert client.post("/api/music?name=a", content=b"a" * 30_000_001, headers=CODE).status_code == 413
    assert client.get("/api/music", headers=CODE).json() == []


@pytest.mark.parametrize("sound", [
    {"hosts": [{"name": "سارا", "voice": "nobody"}]},
    {"hosts": [{"name": "سارا:", "voice": "amir"}]},
    {"hosts": [{"name": "مهمان ۲", "voice": "amir"}]},
    {"hosts": [{"name": "رضا", "voice": "amir"}, {"name": "reza", "voice": "amir"}]},
    {"hosts": [{"name": "سارا", "voice": "amir", "speed": 9}]},
    {"style": "loud"}, {"intro": "../../etc/passwd"},
])
def test_bad_sound_is_refused(client, sound):
    body = {"script": "سلام", "marked": True, "sound": sound}
    assert client.post("/api/episodes", json=body, headers=CODE).status_code == 422


def test_edit_keeps_the_sound_it_does_not_mention(client):
    sound = {"style": "lively", "hosts": [{"name": "سارا", "voice": "amir", "speed": 0.9}]}
    made = client.post("/api/episodes", json={"script": "سارا: سلام", "marked": True, "sound": sound}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    client.put(url, json={"script": "سارا: سلام دوست", "speed": 1.1}, headers=CODE)
    done = wait(client, url)
    assert done["sound"]["style"] == "lively" and done["sound"]["hosts"][0]["name"] == "سارا" and done["speed"] == 1.1
    assert done["script"].startswith("سارا: ")


def test_rename_and_duplicate(client):
    made = client.post("/api/episodes", json={"title": "یک", "script": "سلام", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    assert client.patch(url, json={"title": " دو "}, headers=CODE).json()["title"] == "دو"
    copy = client.post(url + "/duplicate", headers=CODE)
    assert copy.status_code == 201 and copy.json()["title"] == "دو (copy)"
    client.delete(url, headers=CODE)
    copy_url = f"/api/episodes/{copy.json()['id']}"
    assert client.get(copy_url + "/audio").content == b"0123456789"
    assert client.patch(url, json={"title": "x"}, headers=CODE).status_code == 404
    assert client.patch(copy_url, json={"title": "x"}).status_code == 401
    assert client.post(copy_url + "/duplicate").status_code == 401


def test_timeline(client, tmp_path):
    made = client.post("/api/episodes", json={"script": "سلام", "marked": True}, headers=CODE).json()
    url = f"/api/episodes/{made['id']}"
    wait(client, url)
    assert client.get(url + "/timeline", headers=CODE).json() == {"sentences": [], "chapters": []}
    path = tmp_path / "data" / "episodes" / f"{made['id']}.timeline"
    path.write_text('[{"line": 0, "text": "سلام", "start": 0, "end": 1}]', encoding="utf-8")
    assert len(client.get(url + "/timeline", headers=CODE).json()["sentences"]) == 1
    assert client.get(url + "/timeline").status_code == 401


def test_private_voice_is_installed_once(client, tmp_path, monkeypatch):
    model = tmp_path / "private" / "amin.onnx"
    monkeypatch.setattr("podcast.voices.AMIN_MODEL", model)
    put = lambda name, data=b"x": client.put(f"/api/voices/amin/{name}", content=data, headers=CODE).status_code
    assert put("amin.onnx") == put("amin.onnx.part1") == put("other.json") == 404
    assert put("..%2Famin.onnx.json") in (404, 405) and not model.parent.exists()
    assert put("amin.onnx.part00", b"x" * 8_000_001) == 413
    assert put("amin.onnx.part00", b"voi") == put("amin.onnx.part01", b"ce") == put("amin.onnx.json", b"{}") == 204
    assert put("amin.onnx.sha256", hashlib.sha256(b"voice").hexdigest().encode()) == 204
    join_parts(model)  # as when the server starts
    assert model.read_bytes() == b"voice" and put("amin.onnx.part00") == put("amin.onnx.json") == 409
    assert client.get("/api/voices/amin/amin.onnx", headers=CODE).status_code in (404, 405)
