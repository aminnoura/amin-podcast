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
- Use your own host names, each with one of four voices and its own speed.
- Add your own intro, outro and background music, and choose a calm or lively style.
- Follow the text while listening, jump between chapters, and use the speed control, the sleep timer
  and the lock-screen controls.
- Skip the vowel marks, to read the text exactly as written.

**Status:** the server, web app and Docker image work. The iOS and Android apps use the same code
but are not fully tested yet.

## Script format

```
رضا: سلام، به پادکست ما خوش آمدید.
امیر: سلام رضا، [مکث ۲] امروز درباره چی حرف می‌زنیم؟
```

A line that starts with a host's name switches voice. Other lines stay with the current host.
`[مکث ۲]` is a two-second pause (up to ten). A line like `# عنوان` starts a chapter: it is shown in the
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
maestro test -e URL=http://127.0.0.1:8000 -e CODE=<access code> -e SHOTS=. e2e/phone.yaml
```

The second one needs [Maestro](https://maestro.dev) and a running simulator or emulator with the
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
