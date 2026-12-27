"""Runs VoxCPM2 with a Persian LoRA, in its own process with the Python of setup_amin_vox.sh.

`--download` fetches the weights. Otherwise it prints {"ready": true}, then answers each JSON line on stdin:
  {"text", "wav", "transcript", "out", "max_tokens"} -> {"ok": true} or {"ok": false, "error"}
`out` receives 16-bit mono samples at 48,000 Hz. It ends when stdin closes.
"""
import json
import os
import sys
from pathlib import Path

BASE = ("mlx-community/VoxCPM2-bf16", "a7fb80d9056983135a54ca3f71fcc5a637ccddf5")
LORA = ("paksaz/VoxCPM2-Persian", "d37ad8cbc3ce00a63b9f5f8907cc3573b607cdb4")
LORA_DIR = "stageD_best_500"
SEED = 42  # the same text always gives the same reading


def weights(local: bool) -> tuple[str, Path]:
    from huggingface_hub import snapshot_download

    base = snapshot_download(BASE[0], revision=BASE[1], local_files_only=local)
    lora = snapshot_download(LORA[0], revision=LORA[1], allow_patterns=[f"{LORA_DIR}/*"], local_files_only=local)
    return base, Path(lora) / LORA_DIR


def merge_lora(model, folder: Path) -> None:
    import mlx.core as mx
    from mlx.utils import tree_flatten

    config = json.loads((folder / "lora_config.json").read_text())["lora_config"]
    lora = mx.load(str(folder / "lora_weights.safetensors"))
    current = dict(tree_flatten(model.parameters()))
    merged = []
    for key in lora:
        if key.endswith("lora_A"):
            name = key.removesuffix("lora_A")
            old = current[name + "weight"]
            change = lora[name + "lora_B"].astype(mx.float32) @ lora[key].astype(mx.float32)
            merged.append((name + "weight", (old.astype(mx.float32) + change * (config["alpha"] / config["r"])).astype(old.dtype)))
    if not merged:
        raise ValueError("The LoRA is empty.")
    model.load_weights(merged, strict=False)
    mx.eval(model.parameters())


def main() -> None:
    if "--download" in sys.argv:
        weights(local=False)
        return
    # Libraries may print, so keep the real stdout for replies.
    replies = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)

    def reply(message: dict) -> None:
        print(json.dumps(message), file=replies, flush=True)

    try:
        import mlx.core as mx
        import numpy as np
        from mlx_audio.tts.utils import load

        base, lora = weights(local=True)
        model = load(base)
        merge_lora(model, lora)
    except Exception as error:
        return reply({"ready": False, "error": repr(error)})
    reply({"ready": True})
    for line in sys.stdin:
        try:
            job = json.loads(line)
            mx.random.seed(SEED)
            parts = [np.array(r.audio.astype(mx.float32)).reshape(-1) for r in model.generate(
                text=job["text"], ref_audio=job["wav"], prompt_audio=job["wav"],
                prompt_text=job["transcript"], max_tokens=job["max_tokens"])]
            sound = np.concatenate(parts)
            if not len(sound) or not np.isfinite(sound).all():
                raise ValueError("No usable audio.")
            Path(job["out"]).write_bytes((np.clip(sound, -1, 1) * 32767).astype(np.int16).tobytes())
            reply({"ok": True})
        except Exception as error:
            reply({"ok": False, "error": repr(error)})
        finally:
            mx.clear_cache()


if __name__ == "__main__":
    main()
