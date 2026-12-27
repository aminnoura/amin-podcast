"""The sound settings of an episode, as the app sends them and as they are stored."""
import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .script import DEFAULT_CAST, Cast, Host, host_key
from .voices import VOICES

MAX_HOSTS = 20
MusicId = Annotated[str | None, Field(pattern=r"^[0-9a-f]{32}$")]


class HostIn(BaseModel):
    """A name in the script. A built-in name can be listed too, to change its speed or voice."""

    name: str = Field(min_length=1, max_length=40)
    voice: str
    speed: float = Field(default=1.0, ge=0.5, le=1.5)

    @field_validator("name")
    @classmethod
    def clean_name(cls, name: str) -> str:
        name = " ".join(name.split())
        # Digits are written out as words before speech, so a name with digits would be lost.
        if not host_key(name) or re.search(r"[:：\[\]\d]", name):
            raise ValueError("A host name can't have digits, colons or brackets.")
        return name

    @field_validator("voice")
    @classmethod
    def known_voice(cls, voice: str) -> str:
        if voice not in {v.id for v in VOICES}:
            raise ValueError("Unknown voice.")
        return voice


class Sound(BaseModel):
    style: Literal["calm", "lively"] = "calm"
    hosts: list[HostIn] = Field(default=[], max_length=MAX_HOSTS)
    intro: MusicId = None
    outro: MusicId = None
    background: MusicId = None
    background_volume: Literal["soft", "medium", "strong"] = "soft"

    @model_validator(mode="after")
    def different_names(self):
        keys = [_names(host.name)[0] for host in self.hosts]
        if len(set(keys)) < len(keys):
            raise ValueError("Two hosts have the same name.")
        return self

    def cast(self) -> Cast:
        cast = dict(DEFAULT_CAST)
        for host in self.hosts:
            cast |= {name: Host(host.voice, host.speed) for name in _names(host.name)}
        return cast

    def music(self) -> set[str]:
        return {m for m in (self.intro, self.outro, self.background) if m}


def _names(name: str) -> tuple[str, ...]:
    """Every spelling of a built-in host changes together: رضا and Reza are the same host."""
    key = host_key(name)
    return next((v.aliases for v in VOICES if key in v.aliases), (key,))
