"""Shared paths and small helpers for the alignment pipeline."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent
SOURCES_DIR = PIPELINE_DIR / "sources"
OUTPUT_DIR = PIPELINE_DIR / "output"
MFA_ROOT = PIPELINE_DIR / ".mfa"
ENV_BIN = PIPELINE_DIR / ".env" / "bin"

SAMPLE_RATE = 16_000


@dataclass(frozen=True)
class Paths:
    source_id: str

    @property
    def src(self) -> Path:
        return SOURCES_DIR / self.source_id

    @property
    def out(self) -> Path:
        p = OUTPUT_DIR / self.source_id
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def audio(self) -> Path:
        return self.src / "audio.mp3"

    @property
    def transcript(self) -> Path:
        return self.src / "transcript.txt"

    @property
    def overrides(self) -> Path:
        return self.src / "overrides.json"

    @property
    def wav16k(self) -> Path:
        return self.out / "audio16k.wav"

    def file(self, name: str) -> Path:
        return self.out / name


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data, *, compact: bool = False) -> None:
    if compact:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(data, ensure_ascii=False, indent=2)
    path.write_text(text + "\n", encoding="utf-8")


def decode_wav16k(paths: Paths) -> Path:
    """Decode the source audio once to 16 kHz mono PCM, the domain every stage measures time in."""
    if not paths.wav16k.exists():
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", str(paths.audio), "-ac", "1",
             "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(paths.wav16k)],
            check=True,
        )
    return paths.wav16k


def fmt_time(seconds: float) -> str:
    m, s = divmod(seconds, 60)
    return f"{int(m):02d}:{s:06.3f}"
