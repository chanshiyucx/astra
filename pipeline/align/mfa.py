"""Stage 6: phone-level forced alignment of every segment with Montreal Forced Aligner."""

from __future__ import annotations

import json
import os
import shutil
import subprocess

import soundfile as sf

from .common import ENV_BIN, MFA_ROOT, SAMPLE_RATE, Paths, decode_wav16k, read_json, write_json

MODEL = "english_us_arpa"
# Pronunciations the base dictionary lacks or gets wrong (they replace its entries). Other unknown
# words get one from MFA's G2P model.
LEXICON = {
    "tse": ["T S EY1", "S EY1"],  # Lucy Tse, the show's co-host
}
MFA_CONFIG = """\
beam: 100
retry_beam: 400
"""


def _dictionary(work) -> str:
    """The base dictionary with LEXICON's entries swapped in."""
    base = MFA_ROOT / "pretrained_models" / "dictionary" / f"{MODEL}.dict"
    custom = work / "dictionary.dict"
    with custom.open("w", encoding="utf-8") as out:
        for line in base.open(encoding="utf-8"):
            if line.split("\t", 1)[0] not in LEXICON:
                out.write(line)
        for word, prons in LEXICON.items():
            out.writelines(f"{word}\t{pron}\n" for pron in prons)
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
    dictionary = _dictionary(work)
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
        if len(words) != j - i:
            failed.append(seg["id"])
            continue
        for k, (start, end, _) in enumerate(words):
            fine[i + k] = {"start": round(seg["start"] + start, 3), "end": round(seg["start"] + end, 3)}

    write_json(paths.file("fine.json"), {"words": fine, "failedSegments": failed}, compact=True)
    ok = sum(f is not None for f in fine)
    print(f"[mfa] aligned {ok}/{len(spoken)} words; failed segments: {failed or 'none'}")
