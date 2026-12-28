"""The hosts a script can use. To add a voice, add an entry and its model files."""
import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

MODELS_DIR = Path(os.environ.get("MODELS_DIR", Path(__file__).parent.parent / "models"))
VOX_PYTHON = Path(os.environ.get("VOX_PYTHON", Path(__file__).parent.parent / ".venv-vox" / "bin" / "python"))
VOX_ID = "amin_vox"
# A private voice: it is only in the data folder, never in Git or the image. Restart after adding it.
AMIN_MODEL = Path(os.environ.get("DATA_DIR", "data")).absolute() / "voices" / "amin.onnx"


@dataclass(frozen=True)
class Voice:
    id: str
    label: str
    script_name: str  # what the app inserts, e.g. "رضا"
    aliases: tuple[str, ...]
    model: str | Path  # a name in MODELS_DIR, or a full path

    @property
    def path(self) -> Path:
        return MODELS_DIR / self.model

    @property
    def is_private(self) -> bool:
        return self.model == AMIN_MODEL

    @property
    def is_vox(self) -> bool:
        return self.id == VOX_ID

    @property
    def available(self) -> bool:
        """Amin's voices are only where they were set up. The others are always installed."""
        if self.is_private:
            return installed(self.path)
        return not self.is_vox or (VOX_PYTHON.is_file() and (self.path / "reference.wav").is_file())


def installed(model: Path) -> bool:
    return model.is_file() and Path(f"{model}.json").is_file()


def join_parts(model: Path) -> None:
    """Hosts that limit the size of an upload get the model in pieces: amin.onnx.part00, .part01 and so on.

    amin.onnx.sha256 holds the checksum of the whole. Nothing changes until every piece is there.
    """
    parts, checksum = sorted(model.parent.glob(f"{model.name}.part*")), Path(f"{model}.sha256")
    if not parts or not checksum.is_file():
        return
    whole = Path(f"{model}.joining")
    digest = hashlib.sha256()
    with whole.open("wb") as out:
        for part in parts:
            data = part.read_bytes()
            digest.update(data)
            out.write(data)
    if digest.hexdigest() != checksum.read_text().split()[0]:
        whole.unlink()
        return
    whole.replace(model)
    for done in (*parts, checksum):
        done.unlink()


join_parts(AMIN_MODEL)
# Two voices can be Amin. The name belongs to the fast one where it is installed.
_AMIN = ("Amin", "امین", ("امین", "amin"))
_AMIN_VOX = ("Amin Vox", "امین وکس", ("امین وکس", "amin vox"))
if not installed(AMIN_MODEL):
    _AMIN, _AMIN_VOX = ("Amin", "امین", ()), ("Amin", "امین", ("امین", "amin", "amin vox"))

VOICES = (
    Voice("reza_ibrahim", "Reza", "رضا", ("رضا", "reza"), "fa_IR-reza_ibrahim-medium.onnx"),
    Voice("amir", "Amir", "امیر", ("امیر", "amir"), "fa_IR-amir-medium.onnx"),
    Voice("ganji", "Ganji", "گنجی", ("گنجی", "ganji"), "fa_IR-ganji-medium.onnx"),
    Voice("ganji_adabi", "Ganji Adabi", "گنجی ادبی", ("گنجی ادبی", "ganji adabi"), "fa_IR-ganji_adabi-medium.onnx"),
    Voice("amin", *_AMIN, AMIN_MODEL),
    Voice(VOX_ID, *_AMIN_VOX, "amin_vox"),
)
DEFAULT_VOICE = VOICES[0]
# Containers see every core of the machine, not their own share, so libraries must be told.
THREADS = int(os.environ.get("THREADS", "2"))
G2P_MODEL = MODELS_DIR / "persian-g2p-0.6b.Q4_K_M.gguf"


def needs_marks(voice_id: str) -> bool:
    """VoxCPM reads plain Persian text; added vowel marks don't help it."""
    return voice_id != VOX_ID
