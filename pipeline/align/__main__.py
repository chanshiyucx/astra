"""CLI: python -m align run <source_id> [--from STAGE] [--skip-asr] | python -m align publish [ids...]"""

from __future__ import annotations

import argparse
import time

from . import asr, build, ctc, mfa, normalize, publish, segment
from .common import Paths

STAGES = ["normalize", "asr", "ctc", "segment", "mfa", "build"]


def main() -> None:
    parser = argparse.ArgumentParser(prog="align")
    sub = parser.add_subparsers(dest="cmd", required=True)
    run = sub.add_parser("run", help="run the pipeline for one source")
    run.add_argument("source_id")
    run.add_argument("--from", dest="start", choices=STAGES, default="normalize")
    run.add_argument("--to", dest="stop", choices=STAGES, default="build")
    run.add_argument("--skip-asr", action="store_true", help="reuse asr.json even if starting earlier")
    run.add_argument("-j", "--jobs", type=int, default=8)
    pub = sub.add_parser("publish", help="collect built lessons into dist/ for upload")
    pub.add_argument("ids", nargs="*", help="lesson ids (default: every built lesson)")
    args = parser.parse_args()

    if args.cmd == "publish":
        publish.run(args.ids)
        return

    paths = Paths(args.source_id)
    if not paths.audio.exists() or not paths.transcript.exists():
        parser.error(f"{paths.src} needs audio.mp3 and transcript.txt")

    stages = STAGES[STAGES.index(args.start): STAGES.index(args.stop) + 1]
    for stage in stages:
        if stage == "asr" and (args.skip_asr or args.start != "asr") and paths.file("asr.json").exists():
            print("[asr] reuse cached asr.json")
            continue
        t0 = time.time()
        if stage == "normalize":
            normalize.run(paths)
        elif stage == "asr":
            asr.run(paths)
        elif stage == "ctc":
            ctc.run(paths)
        elif stage == "segment":
            segment.run(paths)
        elif stage == "mfa":
            mfa.run(paths, jobs=args.jobs)
        elif stage == "build":
            build.run(paths)
        print(f"  ({stage} {time.time() - t0:.1f}s)")


if __name__ == "__main__":
    main()
