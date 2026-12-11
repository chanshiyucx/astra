"""CLI.

  python -m align run [LESSON ...]   align the given lessons (directory names under library/lessons/);
                                     without names, every lesson whose alignment.json is missing or
                                     older than its audio or transcript. Exits 1 if any has problems.
  python -m align catalog            check every lesson and write library/catalog.json
"""

from __future__ import annotations

import argparse
import sys
import time

from . import asr, build, catalog, ctc, mfa, normalize, segment, verify
from .common import LESSONS_DIR, Paths


def align(paths: Paths, jobs: int) -> int:
    """Run every stage for one lesson; returns the number of problems in its report."""
    stages = [
        ("normalize", lambda: normalize.run(paths)),
        ("asr", lambda: asr.run(paths)),
        ("verify", lambda: verify.run(paths)),
        ("ctc", lambda: ctc.run(paths)),
        ("segment", lambda: segment.run(paths)),
        ("mfa", lambda: mfa.run(paths, jobs=jobs)),
        ("build", lambda: build.run(paths)),
    ]
    result = 0
    for name, stage in stages:
        if name == "asr" and paths.is_fresh(paths.file("asr.json")):
            print("[asr] reuse asr.json")  # the slow step; redone only when the audio changes
            continue
        t0 = time.time()
        result = stage()
        print(f"  ({name} {time.time() - t0:.1f}s)")
    return result  # build's problem count


def main() -> None:
    parser = argparse.ArgumentParser(prog="align")
    sub = parser.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="align lessons (default: those that are new or changed)")
    run.add_argument("lessons", nargs="*", metavar="LESSON", help="directory name under library/lessons/")
    run.add_argument("-j", "--jobs", type=int, default=8, help="parallel MFA jobs")
    sub.add_parser("catalog", help="check every lesson and write library/catalog.json")
    args = parser.parse_args()

    if args.cmd == "catalog":
        catalog.run()
        return

    if args.lessons:
        lessons = [Paths(name.rstrip("/").split("/")[-1]) for name in args.lessons]
    else:
        lessons = [Paths(d.name) for d in sorted(LESSONS_DIR.iterdir()) if d.is_dir()]
        lessons = [p for p in lessons if p.audio.exists() and p.transcript.exists() and p.is_stale()]
        if not lessons:
            print("every lesson is up to date")
            return
    for paths in lessons:
        if not paths.audio.exists() or not paths.transcript.exists():
            parser.error(f"{paths.lesson} needs audio.mp3 and transcript.txt")

    results = {}
    for paths in lessons:
        print(f"== {paths.lesson_id}")
        results[paths.lesson_id] = align(paths, args.jobs)
    if len(results) > 1:
        print("== summary")
        for name, problems in results.items():
            print(f"  {name}: {f'{problems} problems, see work/{name}/report.md' if problems else 'ok'}")
    sys.exit(1 if any(results.values()) else 0)


if __name__ == "__main__":
    main()
