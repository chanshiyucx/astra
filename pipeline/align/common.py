"""Shared paths and small helpers for the alignment pipeline."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent
# Everything worth keeping, laid out exactly as served from R2: sync this directory and nothing else.
LIBRARY_DIR = PIPELINE_DIR / "library"
LESSONS_DIR = LIBRARY_DIR / "lessons"
# Caches, intermediate results and reports; safe to delete, rebuilt by rerunning the pipeline.
WORK_DIR = PIPELINE_DIR / "work"
MFA_ROOT = PIPELINE_DIR / ".mfa"
ENV_BIN = PIPELINE_DIR / ".env" / "bin"

SAMPLE_RATE = 16_000


@dataclass(frozen=True)
class Paths:
    lesson_id: str

    @property
    def lesson(self) -> Path:
        """library/lessons/<id>/: inputs and the final alignment.json."""
        return LESSONS_DIR / self.lesson_id

    @property
    def work(self) -> Path:
        """work/<id>/: everything else the stages produce."""
        p = WORK_DIR / self.lesson_id
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def audio(self) -> Path:
        return self.lesson / "audio.mp3"

    @property
    def transcript(self) -> Path:
        return self.lesson / "transcript.txt"

    @property
    def alignment(self) -> Path:
        return self.lesson / "alignment.json"

    @property
    def wav16k(self) -> Path:
        return self.work / "audio16k.wav"

    def file(self, name: str) -> Path:
        """A file in the work directory."""
        return self.work / name

    def is_fresh(self, path: Path) -> bool:
        """A cache derived from the audio alone is reusable if written after the audio last changed."""
        return path.exists() and path.stat().st_mtime >= self.audio.stat().st_mtime

    def is_stale(self) -> bool:
        """alignment.json is missing or older than the audio or transcript."""
        if not self.alignment.exists():
            return True
        built = self.alignment.stat().st_mtime
        return any(f.stat().st_mtime > built for f in (self.audio, self.transcript))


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
    if not paths.is_fresh(paths.wav16k):
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", str(paths.audio), "-ac", "1",
             "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(paths.wav16k)],
            check=True,
        )
    return paths.wav16k


def fmt_time(seconds: float) -> str:
    m, s = divmod(seconds, 60)
    return f"{int(m):02d}:{s:06.3f}"
