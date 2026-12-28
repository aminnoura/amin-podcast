# Amin Podcast

Write a Persian script, get a podcast with several hosts as an MP3.

The server adds the vowel marks and ezafe (اعراب) that Persian text leaves out, you review
them, and [Piper](https://github.com/OHF-Voice/piper1-gpl) voices read the result.

- Listen to a single line before making the whole episode.
- Tap a word to fix how it is read, or a host to give the line to someone else.
- Update the audio after an edit: only the changed sentences are spoken again.
- Find and replace, with or without vowel marks.
- Restore any of the last ten versions of a script.
- Import a `.txt` or `.docx` file.
- Use your own host names, each with one of the voices and its own speed.
- Add your own intro, outro and background music, and choose a calm or lively style.
- Follow the text while listening, jump between chapters, and use the speed control, the sleep timer
  and the lock-screen controls. The audio goes on while you look at other screens.
- Skip the vowel marks, to read the text exactly as written.

### Without a connection

1. The app opens. In a browser too, after the first visit, and it can be installed from there.
2. The list of episodes, their scripts and chapters are kept on the device.
3. Search finds words inside scripts, not only in titles.
4. Favourites.
5. Continue where you stopped, and mark episodes as played or unplayed.
6. Filters: in progress, unplayed, favourites, downloaded.
7. Download episodes and play them.
8. Repeat a sentence, a chapter or the episode.
9. Bookmarks with notes.
10. Export the script as text, or subtitles (SRT) for a video.
11. Choose how far the player jumps.
12. See how much you listened.
13. Start a script from a template, or save your own.
14. See how long a script will be, and who speaks how much.
15. Check a script for likely mistakes, such as an unknown host or a repeated word.
16. Undo and redo.
17. Keep several drafts.
18. Make or update an episode: it waits on the device and is sent when the server can be reached.
    If the episode was changed somewhere else in the meantime, the app asks first.
19. New episodes can be downloaded automatically.
20. See what the downloads take, and remove them.

Adding vowel marks for review, listening to a single line and making audio need the server. A browser
keeps files only on `https` addresses and on `localhost`. What is kept belongs to one device: drafts,
bookmarks and favourites are not sent to the server.

**Status:** the server, web app and Docker image work. The iOS and Android apps use the same code
but are not fully tested yet.

## Script format

```
رضا: سلام، به پادکست ما خوش آمدید.
امیر: سلام رضا، [مکث ۲] امروز درباره چی حرف می‌زنیم؟
```

A line that starts with a host's name switches voice. Other lines stay with the current host.
`[مکث ۲]` is a two-second pause (up to ten), and `[مکث ۰٫۳]` a short one. A line like `# عنوان` starts a chapter: it is shown in the
app and saved in the MP3, but not read aloud.

## Run the server

Needs Python 3.12 and about 650 MB for the models.

```sh
cd server
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
./download_models.sh
.venv/bin/pytest
ACCESS_CODE=choose-a-long-random-value .venv/bin/uvicorn podcast.main:app --port 8000
```

Every request except audio and `/api/health` needs the header `X-Access-Code`.

### Amin's own voice (optional)

The host `امین` (Amin) copies a real voice from one recording with
[VoxCPM2](https://github.com/OpenBMB/VoxCPM) and a
[Persian LoRA](https://huggingface.co/paksaz/VoxCPM2-Persian). It needs an Apple Silicon Mac, `uv`
and about 7 GB, so it can't run in the Docker image. Servers without it don't show it.

```sh
./setup_amin_vox.sh <path to the "amin vox" model folder>
```

- It sounds more natural than the Piper voices but is slow: a minute of speech takes a few minutes.
  Sentences that didn't change are not spoken again.
- Vowel marks are not added to its lines. Marks you type yourself are kept. The calm and lively
  styles don't change it.
- The LoRA is licensed CC BY-NC 4.0, so use this voice only for non-commercial episodes.
- The recording stays in `server/models/amin_vox`, which Git and Docker ignore.

### A private Piper voice (optional)

A server that has the files `amin.onnx` and `amin.onnx.json` in `<data folder>/voices` also offers
the host `امین` (Amin). It is an ordinary Piper voice, so it is fast and needs no Mac. The files are not
part of this repository or the Docker image. Restart the server after adding or replacing them.
Without access to the folder, send each file with `PUT /api/voices/amin/<file name>`: `amin.onnx` in pieces
(`split -b 7m -d amin.onnx amin.onnx.part`), `amin.onnx.sha256` (its checksum) and `amin.onnx.json`. The server
joins the pieces when it starts. This works only until a voice is installed.
Where both voices exist, the VoxCPM2 one is called `امین وکس` (Amin Vox).

## Run the app

Needs Node 22 or newer. To use it in a browser, build it once and let the server host it:

```sh
cd app
npm install
npx expo export -p web
cd ../server
ACCESS_CODE=choose-a-long-random-value WEB_DIR=../app/dist .venv/bin/uvicorn podcast.main:app --port 8000
```

Open http://localhost:8000 and enter the access code in Settings.

For iOS or Android, run `npx expo run:ios` or `npx expo run:android` in `app`, then enter the
server address in Settings.

## Test the app

With the server running on an empty data folder (`DATA_DIR`), in `app`:

```sh
node e2e/click-through.mjs http://localhost:8000 <access code>   # the web app, in Chrome
node e2e/offline.mjs http://localhost:8000 <access code>         # the same, without a connection
maestro test -e URL=http://127.0.0.1:8000 -e CODE=<access code> -e SHOTS=. e2e/phone.yaml
```

The last one needs [Maestro](https://maestro.dev) and a running simulator or emulator with the
app installed. On Android, run `adb reverse tcp:8000 tcp:8000` first and use a debug build.

## How vowel marks are chosen

1. A language model predicts how each sentence is pronounced, from context.
2. The prediction is aligned with the letters to find where marks could go.
3. eSpeak, which Piper uses to read text, tries the options. The fewest marks that give the
   predicted sounds are kept.

Your words are never changed. Numbers are written out, and commas are added between long clauses
so the voice can pause. Marks you type yourself are kept, and corrections can be saved to a
dictionary.

## Models

Downloaded separately, not stored in this repository.

| Model | Used for |
|---|---|
| [fa_IR-reza_ibrahim-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/reza_ibrahim/medium) | Reza |
| [fa_IR-amir-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/amir/medium) | Amir |
| [fa_IR-ganji-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/ganji/medium) | Ganji |
| [fa_IR-ganji_adabi-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/ganji_adabi/medium) | Ganji Adabi |
| [persian-g2p-0.6b](https://huggingface.co/mehdi-hf/persian-g2p-0.6b) ([GGUF](https://huggingface.co/mradermacher/persian-g2p-0.6b-GGUF)) | Pronunciation |
