# Amin Podcast

Write a Persian script, get a two-host podcast as an MP3.

The server adds the vowel marks and ezafe (اعراب) that Persian text leaves out, you review
them, and two [Piper](https://github.com/OHF-Voice/piper1-gpl) voices read the result.

**Status:** the server works. The app (iOS, Android and web) and the Docker image are in progress.

## Script format

```
رضا: سلام، به پادکست ما خوش آمدید.
امیر: سلام رضا، امروز درباره چی حرف می‌زنیم؟
```

A line that starts with a host's name switches voice. Other lines stay with the current host.

## Run the server

Needs Python 3.12 and about 520 MB for the models.

```sh
cd server
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
./download_models.sh
.venv/bin/pytest
ACCESS_CODE=choose-a-long-random-value .venv/bin/uvicorn podcast.main:app --port 8000
```

Every request except audio and `/api/health` needs the header `X-Access-Code`.

## How vowel marks are chosen

1. A language model predicts how each sentence is pronounced, from context.
2. The prediction is aligned with the letters to find where marks could go.
3. eSpeak, which Piper uses to read text, tries the options. The fewest marks that give the
   predicted sounds are kept.

Letters are never changed, only marks added; numbers are first written out as words. Marks you
type yourself are kept, and corrections can be saved to a dictionary.

## Models

Downloaded separately, not stored in this repository.

| Model | Used for |
|---|---|
| [fa_IR-reza_ibrahim-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/reza_ibrahim/medium) | Reza |
| [fa_IR-amir-medium](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/amir/medium) | Amir |
| [persian-g2p-0.6b](https://huggingface.co/mehdi-hf/persian-g2p-0.6b) ([GGUF](https://huggingface.co/mradermacher/persian-g2p-0.6b-GGUF)) | Pronunciation |
