#!/bin/sh
# Adds Amin's own voice. Needs an Apple Silicon Mac, uv, and about 7 GB for the model.
# Usage: setup_amin_vox.sh <folder of the "amin vox" model: raw/*.wav and transcripts/*.txt>
# The Persian part of the model is CC BY-NC 4.0: only for non-commercial use.
set -eu
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "This voice needs an Apple Silicon Mac." >&2; exit 1; }
command -v uv >/dev/null || { echo "Install uv first: brew install uv" >&2; exit 1; }
[ $# -eq 1 ] || { echo "Usage: $0 <amin vox folder>" >&2; exit 1; }
source=$(cd "$1" && pwd)
cd "$(dirname "$0")"
name=$(sed -n 's/.*"reference_clip_id": *"\([^"]*\)".*/\1/p' "$source/voxcpm.json")
[ -f "$source/raw/$name.wav" ] && [ -f "$source/transcripts/$name.txt" ] || { echo "No recording found in $source" >&2; exit 1; }
[ -x .venv-vox/bin/python ] || uv venv --python 3.12 .venv-vox
uv pip install --python .venv-vox/bin/python "mlx-audio==0.5.8" "mlx==0.32.3" "transformers==5.19.0" "huggingface-hub>=1" soundfile scipy
.venv-vox/bin/python -P podcast/vox_worker.py --download
# Last, because the server shows the voice once these exist. Private: never commit the recording.
mkdir -p models/amin_vox
cp "$source/transcripts/$name.txt" models/amin_vox/reference.txt
cp "$source/raw/$name.wav" models/amin_vox/reference.wav
echo "Ready. Restart the server and choose the host Amin (امین)."
