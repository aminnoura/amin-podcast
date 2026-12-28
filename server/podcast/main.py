"""HTTP API. Run with: uvicorn podcast.main:app"""
import logging
import os
import queue
import re
import secrets
import tempfile
import threading
import time
import uuid
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .diacritize import Diacritizer, load_model
from .importer import MAX_BYTES, ImportFailed, read_script
from .mix import MAX_MUSIC_BYTES, MUSIC_RATE, MusicError, decode_music
from .script import DEFAULT_CAST, PAUSE, Cast, has_speech, normalize, parse_lines, strip_marks
from .sound import Sound
from .store import Store
from .synth import Cache, Cancelled, speak
from . import voices as voices_module
from .voices import G2P_MODEL, VOICES, needs_marks

log = logging.getLogger("uvicorn.error")
MAX_SCRIPT = 20_000
MAX_WAITING = 20
MAX_TRACKS = 20
MAX_VOICE_PART = 8_000_000
PREVIEW_SECONDS = 600


class ScriptIn(BaseModel):
    script: str = Field(min_length=1, max_length=MAX_SCRIPT)
    sound: Sound = Sound()  # the host names in it are needed to read the script


class EpisodeIn(ScriptIn):
    title: str = Field(default="", max_length=200)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    marked: bool = False  # False: add vowel marks before speaking
    auto_marks: bool = True  # False: never add marks, also not to lines written later
    request_id: str | None = Field(default=None, max_length=64)  # sending the same one again makes nothing new


class TitleIn(BaseModel):
    title: str = Field(max_length=200)


class EditIn(BaseModel):
    """What is left out stays as it is."""

    script: str = Field(min_length=1, max_length=MAX_SCRIPT)
    speed: float | None = Field(default=None, ge=0.5, le=2.0)
    sound: Sound | None = None


def save_file(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".new")
    partial.write_bytes(data)
    partial.replace(target)


def lines_to_mark(old: list[str], new: str, cast: Cast = DEFAULT_CAST) -> list[int]:
    """New sentences without any marks. Lines where only marks changed are the user's corrections."""
    def words(text: str) -> str:  # a new host or pause doesn't make the words new
        return " ".join(strip_marks(PAUSE.sub(" ", text)).split())

    known = {words(line.text) for script in old for line in parse_lines(script, cast)}
    return [i for i, line in enumerate(parse_lines(new, cast))
            if needs_marks(line.voice_id) and strip_marks(line.text) == line.text and words(line.text) not in known and has_speech(line.text, cast)]


class PreviewIn(BaseModel):
    script: str = Field(min_length=1, max_length=2_000)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    sound: Sound = Sound()


class WordIn(BaseModel):
    marked: str = Field(min_length=1, max_length=60, pattern=r"^\S+$")


class Worker:
    """Runs one job at a time: the free server has about one and a half cores."""

    def __init__(self, store: Store, predict=None):
        self.store = store
        self.cache = Cache(store.root / "cache")
        self._predict = predict
        self._queue: queue.Queue = queue.Queue(MAX_WAITING)
        self.marking: OrderedDict[str, dict] = OrderedDict()
        threading.Thread(target=self._run, daemon=True).start()

    def add(self, job) -> None:
        try:
            self._queue.put_nowait(job)
        except queue.Full:
            raise HTTPException(429, "The server is busy. Try again in a few minutes.")

    def _run(self) -> None:
        while True:
            job = self._queue.get()
            try:
                job()
            except Exception:
                log.exception("Job failed")

    def _mark(self, script: str, progress, cast: Cast) -> str:
        if self._predict is None:
            self._predict = load_model(G2P_MODEL)
        return Diacritizer(self._predict).mark_script(script, self.store.dictionary(), progress, cast)

    def start_marking(self, script: str, cast: Cast) -> dict:
        state = {"id": uuid.uuid4().hex, "status": "queued", "progress": 0.0, "script": None, "error": None}

        def job():
            state["status"] = "running"
            try:
                state["script"] = self._mark(script, lambda p: state.update(progress=p), cast)
                state["status"] = "done"
            except Exception:
                state.update(status="failed", error="Could not add vowel marks.")
                raise

        self.add(job)
        self.marking[state["id"]] = state
        while len(self.marking) > 100:
            self.marking.popitem(last=False)
        return state

    def start_episode(self, episode: dict) -> None:
        episode_id, store = episode["id"], self.store

        def job():
            current = store.update(episode_id, status="running")
            if not current:
                return  # deleted while waiting
            last = 0.0

            def progress(value: float) -> None:
                nonlocal last
                if value - last >= 0.01:
                    last = value
                    store.update(episode_id, progress=round(value, 2))

            try:
                sound = Sound(**current.get("sound", {}))
                script = current["script"]
                if not current["marked"]:
                    script = self._mark(script, lambda p: progress(p * 0.4), sound.cast())
                    store.update(episode_id, script=script, marked=True)
                elif current.get("to_mark"):
                    lines = script.split("\n")
                    for done, i in enumerate(current["to_mark"], 1):
                        lines[i] = self._mark(lines[i], lambda _: None, sound.cast())
                        progress(0.4 * done / len(current["to_mark"]))
                    script = "\n".join(lines)
                    store.update(episode_id, script=script, to_mark=None)
                start = last
                seconds = speak(script, store.audio(episode_id), current["speed"],
                                lambda p: progress(start + p * (1 - start)),
                                lambda: store.get(episode_id) is None, self.cache, store.timeline(episode_id),
                                sound, store.music)
                if not store.update(episode_id, status="done", progress=1.0, duration=seconds):
                    store.audio(episode_id).unlink(missing_ok=True)
            except Cancelled:
                pass
            except Exception:
                store.update(episode_id, status="failed", error="Could not create the audio.")
                raise

        self.add(job)


def create_app(data_dir: Path, access_code: str, web_dir: Path | None = None, predict=None) -> FastAPI:
    if not access_code:
        raise RuntimeError("Set ACCESS_CODE to a long random value.")
    store = Store(data_dir)
    state: dict = {}

    @asynccontextmanager
    async def lifespan(_):
        state["worker"] = Worker(store, predict)
        with tempfile.TemporaryDirectory() as state["previews_path"]:
            yield

    def check(x_access_code: str = Header(default="")) -> None:
        if not secrets.compare_digest(x_access_code.encode(), access_code.encode()):
            raise HTTPException(401, "Wrong access code.")

    app = FastAPI(title="Podcast", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    # Access is by header, never cookies, so other origins gain nothing without the code.
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    public, api = APIRouter(prefix="/api"), APIRouter(prefix="/api", dependencies=[Depends(check)])

    def found(value):
        if value is None:
            raise HTTPException(404, "Not found.")
        return value

    def readable(script: str, sound: Sound) -> str:
        if not has_speech(script, sound.cast()):
            raise HTTPException(422, "The script has nothing to read.")
        return script

    def with_music(sound: Sound) -> Sound:
        if sound.music() - {track["id"] for track in store.list_music()}:
            raise HTTPException(422, "That music is no longer on the server. Choose it again.")
        return sound

    async def read_body(request: Request, limit: int) -> bytes:
        data = bytearray()
        async for chunk in request.stream():
            data += chunk
            if len(data) > limit:
                raise HTTPException(413, f"That file is too large. The limit is {limit // 1_000_000} MB.")
        return bytes(data)

    @public.get("/health")
    def health():
        return {"ok": True}

    # Audio players can't send the header, so the unguessable id is the key here.
    @public.api_route("/episodes/{episode_id}/audio", methods=["GET", "HEAD"])
    def audio(episode_id: str, download: bool = False):
        episode = found(store.get(episode_id))
        if episode["status"] != "done":
            raise HTTPException(404, "Not ready.")
        name = {"filename": f"{episode['title'] or 'podcast'}.mp3"} if download else {}
        return FileResponse(store.audio(episode_id), media_type="audio/mpeg", **name)

    @api.get("/voices")
    def voices():
        return [{"id": v.id, "label": v.label, "scriptName": v.script_name, "aliases": v.aliases}
                for v in VOICES if v.available]

    @api.put("/voices/amin/{name}", status_code=204)
    async def add_voice_file(request: Request, name: str):
        """Installs the private voice once, in pieces (see voices.join_parts). It can't be downloaded or replaced here."""
        if not re.fullmatch(r"amin\.onnx\.(json|sha256|part\d\d)", name):
            raise HTTPException(404, "Not found.")
        if voices_module.installed(voices_module.AMIN_MODEL):
            raise HTTPException(409, "The voice is already installed.")
        data = await read_body(request, MAX_VOICE_PART)
        target = voices_module.AMIN_MODEL.with_name(name)
        await run_in_threadpool(save_file, target, data)

    @api.post("/diacritize", status_code=202)
    def diacritize(body: ScriptIn):
        return state["worker"].start_marking(readable(body.script, body.sound), body.sound.cast())

    @api.get("/diacritize/{job_id}")
    def diacritize_status(job_id: str):
        return found(state["worker"].marking.get(job_id))

    @api.get("/dictionary")
    def dictionary():
        return store.dictionary()

    @api.put("/dictionary")
    def set_word(body: WordIn):
        marked = normalize(body.marked)
        word = strip_marks(marked)
        if not word or word == marked:
            raise HTTPException(422, "Write the word with its vowel marks.")
        return store.set_word(word, marked)

    @api.delete("/dictionary/{word}")
    def delete_word(word: str):
        return store.set_word(word, None)

    @api.get("/episodes")
    def episodes():
        return [{k: v for k, v in e.items() if k != "script"} for e in store.list()]

    @api.post("/episodes", status_code=202)
    def create(body: EpisodeIn):
        if made := store.made_by(body.request_id):
            return made
        episode = store.create(body.title.strip(), readable(body.script, body.sound), body.speed,
                               body.marked or not body.auto_marks, body.auto_marks,
                               with_music(body.sound).model_dump(), body.request_id)
        try:
            state["worker"].start_episode(episode)
        except HTTPException:
            store.delete(episode["id"])
            raise
        return episode

    @api.get("/episodes/{episode_id}")
    def episode(episode_id: str):
        return found(store.get(episode_id))

    @api.put("/episodes/{episode_id}", status_code=202)
    def edit(episode_id: str, body: EditIn):
        """Change the script or its sound, and make the audio again."""
        old = found(store.get(episode_id))
        if old["status"] in ("queued", "running"):
            raise HTTPException(409, "This episode is still being created.")
        sound = with_music(body.sound) if body.sound else Sound(**old.get("sound", {}))
        cast = sound.cast()
        earlier = [old["script"], *(v["script"] for v in store.list_versions(episode_id))]
        adds_marks = old["marked"] and old.get("auto_marks", True)
        updated = store.update(
            episode_id, script=readable(body.script, sound), status="queued", progress=0.0, error=None,
            speed=body.speed or old["speed"], sound=sound.model_dump(),
            to_mark=lines_to_mark(earlier, body.script, cast) if adds_marks else None,
            revision=old.get("revision", 0) + 1)
        try:
            state["worker"].start_episode(updated)
        except HTTPException:
            store.update(episode_id, **old)
            raise
        if old["script"] != body.script:
            store.keep_version(old)
        return updated

    @api.patch("/episodes/{episode_id}")
    def rename(episode_id: str, body: TitleIn):
        return found(store.update(episode_id, title=body.title.strip()))

    @api.post("/episodes/{episode_id}/duplicate", status_code=201)
    def duplicate(episode_id: str):
        episode = found(store.get(episode_id))
        if episode["status"] in ("queued", "running"):
            raise HTTPException(409, "This episode is still being created.")
        return found(store.duplicate(episode_id, f"{episode['title'][:190]} (copy)".strip()))

    @api.get("/episodes/{episode_id}/timeline")
    def timeline(episode_id: str):
        found(store.get(episode_id))
        return store.read_timeline(episode_id)

    @api.get("/episodes/{episode_id}/versions")
    def versions(episode_id: str):
        found(store.get(episode_id))
        return store.list_versions(episode_id)

    @api.post("/preview")
    def preview(body: PreviewIn):
        """Speak a line exactly as written. The link works for ten minutes."""
        folder = Path(state["previews_path"])
        for old in folder.glob("*.mp3"):
            if time.time() - old.stat().st_mtime > PREVIEW_SECONDS:
                old.unlink(missing_ok=True)
        name = uuid.uuid4().hex
        sound = Sound(style=body.sound.style, hosts=body.sound.hosts)  # without music
        speak(readable(body.script, sound), folder / f"{name}.mp3", body.speed, cache=state["worker"].cache, sound=sound)
        return {"id": name}

    @public.api_route("/previews/{name}/audio", methods=["GET", "HEAD"])
    def preview_audio(name: str):
        path = Path(state["previews_path"]) / f"{name}.mp3"
        if not (name.isalnum() and path.exists() and time.time() - path.stat().st_mtime < PREVIEW_SECONDS):
            raise HTTPException(404, "This preview has expired.")
        return FileResponse(path, media_type="audio/mpeg")

    @api.get("/music")
    def music():
        return store.list_music()

    @api.post("/music", status_code=201)
    async def add_music(request: Request, name: str = Query(min_length=1, max_length=200)):
        if len(store.list_music()) >= MAX_TRACKS:
            raise HTTPException(409, f"You have {MAX_TRACKS} music files. Remove one first.")
        data = await read_body(request, MAX_MUSIC_BYTES)
        try:
            decoded = await run_in_threadpool(decode_music, data)
        except MusicError as error:
            raise HTTPException(422, str(error))
        return await run_in_threadpool(store.add_music, name, len(decoded) / MUSIC_RATE, data)

    @api.delete("/music/{music_id}", status_code=204)
    def delete_music(music_id: str):
        if any(music_id in Sound(**e.get("sound", {})).music() for e in store.list()):
            raise HTTPException(409, "An episode uses this music. Choose other music there first.")
        if not store.delete_music(music_id):
            raise HTTPException(404, "Not found.")

    @api.post("/import")
    async def import_file(request: Request):
        data = await read_body(request, MAX_BYTES)
        try:
            script = await run_in_threadpool(read_script, data)
        except ImportFailed as error:
            raise HTTPException(422, str(error))
        if len(script) > MAX_SCRIPT:
            raise HTTPException(422, f"That text is too long. The limit is {MAX_SCRIPT:,} characters.")
        return {"script": script}

    @api.post("/episodes/{episode_id}/retry", status_code=202)
    def retry(episode_id: str):
        if found(store.get(episode_id))["status"] != "failed":
            raise HTTPException(409, "Only failed episodes can be retried.")
        updated = store.update(episode_id, status="queued", progress=0.0, error=None)
        try:
            state["worker"].start_episode(updated)
        except HTTPException:
            store.update(episode_id, status="failed", error="The server was busy.")
            raise
        return updated

    @api.delete("/episodes/{episode_id}", status_code=204)
    def delete(episode_id: str):
        if not store.delete(episode_id):
            raise HTTPException(404, "Not found.")

    app.include_router(public)
    app.include_router(api)
    if web_dir and web_dir.is_dir():
        index = web_dir / "index.html"

        @app.exception_handler(404)
        async def fallback(request, error):
            from fastapi.responses import JSONResponse
            # App routes such as /episode/123 are handled in the browser.
            if request.method == "GET" and not request.url.path.startswith(("/api/", "/_expo/", "/assets/")):
                return FileResponse(index)
            return JSONResponse({"detail": getattr(error, "detail", "Not found.")}, 404)

        app.mount("/", StaticFiles(directory=web_dir, html=True))
    return app


def __getattr__(name: str):  # `podcast.main:app`, built only when a server asks for it
    if name == "app":
        web = os.environ.get("WEB_DIR")
        return create_app(Path(os.environ.get("DATA_DIR", "data")), os.environ.get("ACCESS_CODE", ""), Path(web) if web else None)
    raise AttributeError(name)
