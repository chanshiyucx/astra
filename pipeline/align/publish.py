"""Collect built lessons into dist/, laid out exactly as they are served (R2 bucket root).

    dist/
      catalog.json                  lesson list for the web app
      lessons/<id>/alignment.json
      lessons/<id>/audio.mp3

A lesson's title comes from sources/<id>/meta.json ({"title": "..."}) when present,
otherwise from its first sentence.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from .common import PIPELINE_DIR, Paths, read_json, write_json

DIST = PIPELINE_DIR / "dist"
SCHEMA = 1


def _lesson_ids() -> list[str]:
    out = PIPELINE_DIR / "output"
    return sorted(p.name for p in out.iterdir() if (p / "alignment.json").exists())


def _copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and dst.stat().st_size == src.stat().st_size and dst.stat().st_mtime >= src.stat().st_mtime:
        return
    shutil.copy2(src, dst)


def run(ids: list[str] | None = None) -> None:
    ids = ids or _lesson_ids()
    catalog_path = DIST / "catalog.json"
    lessons = {item["id"]: item for item in read_json(catalog_path)["lessons"]} if catalog_path.exists() else {}

    for lesson_id in ids:
        paths = Paths(lesson_id)
        alignment = read_json(paths.file("alignment.json"))
        meta_path = paths.src / "meta.json"
        meta = read_json(meta_path) if meta_path.exists() else {}
        title = meta.get("title") or alignment["sentences"][0]["text"]

        dest = DIST / "lessons" / lesson_id
        _copy(paths.file(alignment["audio"]), dest / alignment["audio"])
        write_json(dest / "alignment.json", {"schema": SCHEMA, **alignment}, compact=True)
        lessons[lesson_id] = {
            "id": lesson_id,
            "title": title,
            "duration": alignment["duration"],
            "sentences": len(alignment["sentences"]),
        }
        print(f"[publish] {lesson_id}  {title}")

    write_json(catalog_path, {"schema": SCHEMA, "lessons": [lessons[k] for k in sorted(lessons)]})
    print(f"[publish] {len(lessons)} lessons -> {DIST}")
