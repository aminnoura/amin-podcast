import time

import pytest
from fastapi.testclient import TestClient

from podcast import main
from podcast.store import Store

CODE = {"X-Access-Code": "secret"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    def fake_speak(script, out, speed, progress, cancelled):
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
