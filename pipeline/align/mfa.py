"""Stage 4: phone-level forced alignment of every segment with Montreal Forced Aligner."""

from __future__ import annotations

import json
import os
import shutil
import subprocess

import soundfile as sf

from .common import ENV_BIN, MFA_ROOT, SAMPLE_RATE, Paths, decode_wav16k, read_json, write_json
from .normalize import load_overrides

MODEL = "english_us_arpa"
MFA_CONFIG = """\
beam: 100
retry_beam: 400
"""


def _dictionary(paths: Paths, work) -> str:
    """Base dictionary plus per-source pronunciations from overrides.json (these replace base entries)."""
    extra = load_overrides(paths).get("pronunciations", {})
    if not extra:
        return MODEL
    base = MFA_ROOT / "pretrained_models" / "dictionary" / f"{MODEL}.dict"
    custom = work / "dictionary.dict"
    words = {w.lower() for w in extra}
    with custom.open("w", encoding="utf-8") as out:
        for line in base.open(encoding="utf-8"):
            if line.split("\t", 1)[0] not in words:
                out.write(line)
        for w, prons in extra.items():
            for pron in [prons] if isinstance(prons, str) else prons:
                out.write(f"{w.lower()}\t{pron}\n")
    return str(custom)


def run(paths: Paths, *, jobs: int = 8) -> None:
    tokens = read_json(paths.file("tokens.json"))
    seg_data = read_json(paths.file("segments.json"))
    spoken = [s["w"] for s in tokens["spoken"]]
    wav, _ = sf.read(decode_wav16k(paths), dtype="float32")

    work = paths.file("mfa")
    corpus, aligned = work / "corpus", work / "aligned"
    for d in (corpus, aligned):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)

    for seg in seg_data["segments"]:
        name = f"seg_{seg['id']:04d}"
        a, b = int(seg["start"] * SAMPLE_RATE), int(seg["end"] * SAMPLE_RATE)
        sf.write(corpus / f"{name}.wav", wav[a:b], SAMPLE_RATE, subtype="PCM_16")
        i, j = seg["spoken"]
        (corpus / f"{name}.lab").write_text(" ".join(spoken[i:j]) + "\n", encoding="utf-8")

    config = work / "mfa.yaml"
    config.write_text(MFA_CONFIG)
    dictionary = _dictionary(paths, work)
    # MFA shells out to kaldi/openfst binaries that live next to it in the conda env.
    env = {**os.environ, "MFA_ROOT_DIR": str(MFA_ROOT),
           "PATH": f"{ENV_BIN}{os.pathsep}{os.environ.get('PATH', '')}"}
    cmd = [str(ENV_BIN / "mfa"), "align", str(corpus), dictionary, MODEL, str(aligned),
           "--output_format", "json", "--clean", "--final_clean", "--single_speaker",
           "--g2p_model_path", str(MFA_ROOT / "pretrained_models" / "g2p" / f"{MODEL}.zip"),
           "--config_path", str(config), "-j", str(jobs)]
    print("[mfa] aligning", len(seg_data["segments"]), "segments ...")
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
    (work / "mfa.log").write_text(proc.stdout + "\n" + proc.stderr)
    if proc.returncode != 0:
        raise SystemExit(f"mfa align failed, see {work / 'mfa.log'}")

    fine: list[dict | None] = [None] * len(spoken)
    failed = []
    for seg in seg_data["segments"]:
        out = aligned / f"seg_{seg['id']:04d}.json"
        i, j = seg["spoken"]
        if not out.exists():
            failed.append(seg["id"])
            continue
        tiers = json.loads(out.read_text())["tiers"]
        words = [e for e in tiers["words"]["entries"] if e[2] not in ("", "<eps>", "sil", "sp")]
        phones = tiers["phones"]["entries"]
        if len(words) != j - i:
            failed.append(seg["id"])
            continue
        for k, (start, end, label) in enumerate(words):
            ph = [p for p in phones if p[0] >= start - 1e-6 and p[1] <= end + 1e-6]
            fine[i + k] = {
                "start": round(seg["start"] + start, 3),
                "end": round(seg["start"] + end, 3),
                "phones": [[round(seg["start"] + p[0], 3), round(seg["start"] + p[1], 3), p[2]] for p in ph],
                "label": label,
            }

    write_json(paths.file("fine.json"), {"words": fine, "failedSegments": failed}, compact=True)
    ok = sum(f is not None for f in fine)
    print(f"[mfa] aligned {ok}/{len(spoken)} words; failed segments: {failed or 'none'}")
