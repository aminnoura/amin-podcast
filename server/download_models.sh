#!/bin/sh
# Download the voices and the vowel-mark model (about 650 MB) and verify them.
set -eu
dir="${1:-$(dirname "$0")/models}"
mkdir -p "$dir"
cd "$dir"
PIPER=https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/fa/fa_IR
G2P=https://huggingface.co/mradermacher/persian-g2p-0.6b-GGUF/resolve/0e5cbdb168f95973b9191af7d5da3e98b592f971

sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
get() { # url sha256
  file=$(basename "$1")
  if [ -f "$file" ] && [ "$(sum "$file")" = "$2" ]; then echo "ok   $file"; return; fi
  curl -fL --retry 3 -sS -o "$file.part" "$1"
  [ "$(sum "$file.part")" = "$2" ] || { echo "Checksum mismatch: $file" >&2; rm -f "$file.part"; exit 1; }
  mv "$file.part" "$file"; echo "got  $file"
}
get "$PIPER/reza_ibrahim/medium/fa_IR-reza_ibrahim-medium.onnx" 2651a4faf8cd2ccc3c66d2bfee165a3513e7ad65aabea99773bb756aab7b51ec
get "$PIPER/reza_ibrahim/medium/fa_IR-reza_ibrahim-medium.onnx.json" cf082030ba08b2fa75feab74fdcd924f3a3d17e48dbfd4a47b56db645245a6ad
get "$PIPER/amir/medium/fa_IR-amir-medium.onnx" e8c2f4c8381bec787bec81cedf6d0b32ddeb5eaeb136cc1c554014614eefe443
get "$PIPER/amir/medium/fa_IR-amir-medium.onnx.json" fd8f253ea8b1233416d13fecc224ac72aede19e6eaf10a8ec9002dae46969130
get "$PIPER/ganji/medium/fa_IR-ganji-medium.onnx" 6a98504bb77dc2fd3a863c977d37e67a6a525fdf661917385d569a3ff78e6cae
get "$PIPER/ganji/medium/fa_IR-ganji-medium.onnx.json" 9d3e0c0cf00156d8bf38fb7f96bdfbcb21911b37e062a328da0632e3c2cbc465
get "$PIPER/ganji_adabi/medium/fa_IR-ganji_adabi-medium.onnx" e9073b41ae65759dcf95778e569c8f3780406dac99549436f6ab8e7d2336ed72
get "$PIPER/ganji_adabi/medium/fa_IR-ganji_adabi-medium.onnx.json" aa430ceebaa7c96d9cd6b1e73231a393901cabb23a1b7f53e8d85178a5ae70c9
get "$G2P/persian-g2p-0.6b.Q4_K_M.gguf" cfd2ae01e0d5460dd2496ec2ae34310f8c2fa9b1401606a3e2c0aaa1b5f4d0b8
