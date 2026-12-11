"""Write library/catalog.json, the lesson list of the web app, after checking every lesson.

A lesson directory is named "<number>-<title>", e.g. "0016-Attending an Ex’s Wedding". The catalog
lists, for each lesson:
  id     URL slug derived from the name: "0016-attending-an-exs-wedding"
  dir    the directory name, which is also its path in R2
  title  the name without its number, exactly as written: "Attending an Ex’s Wedding"
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from .build import SCHEMA
from .common import LESSONS_DIR, LIBRARY_DIR, Paths, read_json, write_json

NUMBER_PREFIX = re.compile(r"^\d+[\s._-]*")
APOSTROPHES = re.compile(r"['’‘`]")
NON_SLUG = re.compile(r"[^a-z0-9]+")


def title_of(dir_name: str) -> str:
    return NUMBER_PREFIX.sub("", dir_name).strip() or dir_name


def slug_of(dir_name: str) -> str:
    """Lowercase ASCII, apostrophes dropped ("Ex’s" -> "exs"), every other run of symbols -> "-"."""
    ascii_name = unicodedata.normalize("NFKD", dir_name).encode("ascii", "ignore").decode()
    return NON_SLUG.sub("-", APOSTROPHES.sub("", ascii_name.lower())).strip("-")


def _is_vbr(mp3: Path) -> bool:
    """A Xing/VBRI header marks variable bitrate, which browsers seek in inaccurately."""
    with mp3.open("rb") as f:
        head = f.read(10)
        offset = 0
        if head[:3] == b"ID3":  # skip the ID3v2 tag (syncsafe size)
            offset = 10 + sum((b & 0x7F) << (7 * (3 - i)) for i, b in enumerate(head[6:10]))
        f.seek(offset)
        frame = f.read(4096)
    return b"Xing" in frame or b"VBRI" in frame


def _problems(paths: Paths) -> tuple[list[str], list[str]]:
    """(errors that keep the lesson out of the catalog, warnings)."""
    errors, warnings = [], []
    for required in (paths.audio, paths.transcript, paths.alignment):
        if not required.exists():
            errors.append(f"missing {required.name}")
    if errors:
        return errors, warnings
    alignment = read_json(paths.alignment)
    if alignment.get("id") != paths.lesson_id:
        errors.append(f"alignment.json id is {alignment.get('id')!r}, rerun the pipeline")
    if paths.is_stale():
        warnings.append("audio or transcript changed after alignment.json, rerun the pipeline")
    if _is_vbr(paths.audio):
        warnings.append("audio.mp3 is VBR, seeking may drift; re-encode as CBR")
    return errors, warnings


def run() -> None:
    entries = []
    lesson_dirs = sorted(p for p in LESSONS_DIR.iterdir() if p.is_dir()) if LESSONS_DIR.exists() else []

    by_slug: dict[str, list[str]] = {}
    for lesson_dir in lesson_dirs:
        by_slug.setdefault(slug_of(lesson_dir.name), []).append(lesson_dir.name)
    clashes = {slug: names for slug, names in by_slug.items() if len(names) > 1 or not slug}
    if clashes:
        for slug, names in clashes.items():
            print(f"[catalog] ERROR slug {slug!r} is shared by: {', '.join(names)}")
        raise SystemExit("[catalog] rename the lessons above; catalog.json not written")

    for lesson_dir in lesson_dirs:
        paths = Paths(lesson_dir.name)
        errors, warnings = _problems(paths)
        for message in errors:
            print(f"[catalog] SKIP {paths.lesson_id}: {message}")
        for message in warnings:
            print(f"[catalog] WARN {paths.lesson_id}: {message}")
        if errors:
            continue
        alignment = read_json(paths.alignment)
        entries.append({
            "id": slug_of(paths.lesson_id),
            "dir": paths.lesson_id,
            "title": title_of(paths.lesson_id),
            "duration": alignment["duration"],
            "sentences": len(alignment["sentences"]),
        })
    write_json(LIBRARY_DIR / "catalog.json", {"schema": SCHEMA, "lessons": entries})
    print(f"[catalog] {len(entries)} of {len(lesson_dirs)} lessons -> {LIBRARY_DIR / 'catalog.json'}")
