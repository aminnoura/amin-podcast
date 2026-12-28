"""Episodes and the pronunciation dictionary, kept as plain files in the data folder."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
import uuid
from pathlib import Path

MAX_VERSIONS = 10
_ID = re.compile(r"[0-9a-f]{32}")


class Store:
    def __init__(self, root: Path):
        self.root = root
        self.episodes = root / "episodes"
        self.versions = root / "versions"
        self.tracks = root / "music"
        self.tracks.mkdir(parents=True, exist_ok=True)
        self.versions.mkdir(parents=True, exist_ok=True)
        self.episodes.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        for episode in self.list():
            if episode["status"] in ("queued", "running"):
                self.update(episode["id"], status="failed", error="The server restarted before this finished.")

    @staticmethod
    def _write(path: Path, data) -> None:
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        temp.replace(path)

    def _path(self, episode_id: str) -> Path | None:
        return self.episodes / f"{episode_id}.json" if _ID.fullmatch(episode_id) else None

    def audio(self, episode_id: str) -> Path:
        return self.episodes / f"{episode_id}.mp3"

    def create(self, title: str, script: str, speed: float, marked: bool, auto_marks: bool = True,
               sound: dict | None = None, request_id: str | None = None) -> dict:
        episode = {"id": uuid.uuid4().hex, "title": title, "script": script, "speed": speed, "marked": marked,
                   "status": "queued", "progress": 0.0, "duration": None, "error": None, "created": time.time(),
                   "revision": 0, "to_mark": None, "auto_marks": auto_marks, "sound": sound or {},
                   "request_id": request_id}
        with self._lock:
            self._write(self._path(episode["id"]), episode)
        return episode

    def get(self, episode_id: str) -> dict | None:
        path = self._path(episode_id)
        with self._lock:
            return json.loads(path.read_text(encoding="utf-8")) if path and path.exists() else None

    def update(self, episode_id: str, **changes) -> dict | None:
        with self._lock:
            episode = self.get(episode_id)
            if episode:
                episode |= changes
                self._write(self._path(episode_id), episode)
            return episode

    def list(self) -> list[dict]:
        with self._lock:
            found = [json.loads(p.read_text(encoding="utf-8")) for p in self.episodes.glob("*.json")]
        return sorted(found, key=lambda e: e["created"], reverse=True)

    def made_by(self, request_id: str | None) -> dict | None:
        return next((e for e in self.list() if e.get("request_id") == request_id), None) if request_id else None

    def delete(self, episode_id: str) -> bool:
        with self._lock:
            if not self.get(episode_id):
                return False
            self._path(episode_id).unlink()
            self.audio(episode_id).unlink(missing_ok=True)
            self.timeline(episode_id).unlink(missing_ok=True)
            (self.versions / f"{episode_id}.json").unlink(missing_ok=True)
            return True

    def timeline(self, episode_id: str) -> Path:
        return self.episodes / f"{episode_id}.timeline"

    def read_timeline(self, episode_id: str) -> dict:
        """When each sentence and chapter starts. Empty for audio made before this was saved."""
        path = self.timeline(episode_id)
        with self._lock:
            found = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if isinstance(found, list):  # an earlier format, without chapters
            found = {"sentences": found}
        return {"sentences": [], "chapters": []} | found

    def duplicate(self, episode_id: str, title: str) -> dict | None:
        """A separate copy, with its audio but without its earlier versions."""
        with self._lock:
            episode = self.get(episode_id)
            if not episode:
                return None
            copy = episode | {"id": uuid.uuid4().hex, "title": title, "created": time.time(), "revision": 0, "request_id": None}
            for file in (self.audio, self.timeline):
                if file(episode_id).exists():
                    shutil.copyfile(file(episode_id), file(copy["id"]))
            self._write(self._path(copy["id"]), copy)
            return copy

    def list_versions(self, episode_id: str) -> list[dict]:
        """Earlier scripts, newest first."""
        path = self.versions / f"{episode_id}.json"
        with self._lock:
            return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []

    def keep_version(self, episode: dict) -> None:
        with self._lock:
            kept = [v for v in self.list_versions(episode["id"]) if v["script"] != episode["script"]]
            entry = {"script": episode["script"], "saved": time.time()}
            self._write(self.versions / f"{episode['id']}.json", [entry, *kept][:MAX_VERSIONS])

    def add_music(self, name: str, seconds: float, data: bytes) -> dict:
        track = {"id": uuid.uuid4().hex, "name": name, "seconds": round(seconds, 1), "added": time.time()}
        with self._lock:
            self.music(track["id"]).write_bytes(data)
            self._write(self.tracks / f"{track['id']}.json", track)
        return track

    def music(self, music_id: str) -> Path:
        return self.tracks / f"{music_id}.audio"

    def list_music(self) -> list[dict]:
        with self._lock:
            found = [json.loads(p.read_text(encoding="utf-8")) for p in self.tracks.glob("*.json")]
        return sorted(found, key=lambda t: t["added"])

    def delete_music(self, music_id: str) -> bool:
        path = self.tracks / f"{music_id}.json"
        with self._lock:
            if not _ID.fullmatch(music_id) or not path.exists():
                return False
            path.unlink()
            self.music(music_id).unlink(missing_ok=True)
            return True

    def dictionary(self) -> dict[str, str]:
        path = self.root / "dictionary.json"
        with self._lock:
            return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}

    def set_word(self, word: str, marked: str | None) -> dict[str, str]:
        with self._lock:
            words = self.dictionary()
            if marked is None:
                words.pop(word, None)
            else:
                words[word] = marked
            self._write(self.root / "dictionary.json", words)
            return words
