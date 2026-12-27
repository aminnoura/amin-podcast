"""The hosts a script can use. To add a voice, add an entry and its model files."""
import os
from dataclasses import dataclass
from pathlib import Path

MODELS_DIR = Path(os.environ.get("MODELS_DIR", Path(__file__).parent.parent / "models"))


@dataclass(frozen=True)
class Voice:
    id: str
    label: str
    script_name: str  # what the app inserts, e.g. "رضا"
    aliases: tuple[str, ...]
    model: str

    @property
    def path(self) -> Path:
        return MODELS_DIR / self.model


VOICES = (
    Voice("reza_ibrahim", "Reza", "رضا", ("رضا", "reza"), "fa_IR-reza_ibrahim-medium.onnx"),
    Voice("amir", "Amir", "امیر", ("امیر", "amir"), "fa_IR-amir-medium.onnx"),
    Voice("ganji", "Ganji", "گنجی", ("گنجی", "ganji"), "fa_IR-ganji-medium.onnx"),
    Voice("ganji_adabi", "Ganji Adabi", "گنجی ادبی", ("گنجی ادبی", "ganji adabi"), "fa_IR-ganji_adabi-medium.onnx"),
)
DEFAULT_VOICE = VOICES[0]
# Containers see every core of the machine, not their own share, so libraries must be told.
THREADS = int(os.environ.get("THREADS", "2"))
G2P_MODEL = MODELS_DIR / "persian-g2p-0.6b.Q4_K_M.gguf"
