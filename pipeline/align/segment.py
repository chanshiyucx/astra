"""Stage 3b: cut the audio into sentence segments for MFA, and diff transcript against Whisper.

Cuts use CTC word timings and sit at the quietest 10 ms frame of a real pause, so no word is split;
sentences without a pause between them stay in one segment. Long gaps (music) are left out.
Every mismatch between transcript and Whisper is written to diff.md for human review.
"""

from __future__ import annotations

from difflib import SequenceMatcher

import numpy as np
import soundfile as sf

from .common import SAMPLE_RATE, Paths, decode_wav16k, fmt_time, read_json, write_json
from .normalize import core_span, spoken_words

MIN_ANCHOR_BLOCK = 2      # Whisper/transcript equal runs shorter than this count as a diff
MAX_SEGMENT_SEC = 40.0    # only reported; MFA copes with longer segments
EDGE_PAD_SEC = 0.5        # extra audio before the first / after the last word of the file
LONG_GAP_SEC = 1.5        # a gap this long between sentences is treated as non-speech
MIN_PAUSE_SEC = 0.15      # CTC gap that is a pause even if the energy dip is shallow
SILENCE_DB = -40.0        # frame energy (dBFS) that counts as silence for a cut
FRAME = 160               # 10 ms hop at 16 kHz


def hyp_words(asr: dict) -> list[dict]:
    """Normalise Whisper words the same way as the transcript; split multi-word results evenly in time."""
    out = []
    for i, w in enumerate(asr["words"]):
        text = w["text"].strip()
        a, b = core_span(text)
        parts = spoken_words(text[a:b])
        if not parts:
            continue
        step = (w["end"] - w["start"]) / len(parts)
        for k, p in enumerate(parts):
            out.append({"w": p, "start": w["start"] + k * step,
                        "end": w["start"] + (k + 1) * step, "asrIndex": i, "p": w["p"]})
    return out


def frame_energy(wav: np.ndarray) -> np.ndarray:
    n = len(wav) // FRAME
    frames = wav[: n * FRAME].reshape(n, FRAME).astype(np.float64)
    return np.sqrt((frames ** 2).mean(axis=1) + 1e-12)


def db(energy: np.ndarray, t: float) -> float:
    i = min(len(energy) - 1, int(t * SAMPLE_RATE / FRAME))
    return float(20 * np.log10(energy[i]))


def quietest(energy: np.ndarray, lo: float, hi: float) -> float:
    a = max(0, int(lo * SAMPLE_RATE / FRAME))
    b = min(len(energy), max(a + 1, int(hi * SAMPLE_RATE / FRAME)))
    # Smooth over 3 frames so a single low sample inside a word does not win.
    window = np.convolve(energy[a:b], np.ones(3) / 3, mode="same")
    return (a + int(np.argmin(window)) + 0.5) * FRAME / SAMPLE_RATE


def run(paths: Paths) -> dict:
    tokens = read_json(paths.file("tokens.json"))
    asr = read_json(paths.file("asr.json"))
    wav, sr = sf.read(decode_wav16k(paths), dtype="float32")
    assert sr == SAMPLE_RATE
    duration = len(wav) / SAMPLE_RATE
    energy = frame_energy(wav)

    ref = [s["w"] for s in tokens["spoken"]]
    hyp = hyp_words(asr)
    sm = SequenceMatcher(None, ref, [h["w"] for h in hyp], autojunk=False)

    # Whisper agreement only marks where transcript and speech differ ("diff" in QA).
    anchored = [False] * len(ref)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal" and (i2 - i1) >= MIN_ANCHOR_BLOCK:
            for k in range(i1, i2):
                anchored[k] = True

    # Timing comes from the CTC forced alignment of the transcript itself.
    coarse = read_json(paths.file("ctc.json"))["words"]

    # Spoken-word range for every sentence that is actually read.
    ranges = []
    idx = 0
    for s in tokens["sentences"]:
        n = sum(len(tokens["tokens"][t]["spoken"]) for t in s["tokenIds"])
        if n:
            ranges.append((s["id"], idx, idx + n))
        idx += n

    # Between consecutive read sentences: cut in a real pause, or keep them in one segment.
    # A long gap (music, jingle) is cut on both sides and left out of every segment.
    edges = []  # (index into ranges after which we cut, end of left segment, start of right segment)
    for k in range(len(ranges) - 1):
        a_end = coarse[ranges[k][2] - 1]["end"]
        b_start = coarse[ranges[k + 1][1]]["start"]
        gap = b_start - a_end
        if gap >= LONG_GAP_SEC:
            left = quietest(energy, a_end + 0.15, a_end + 0.5)
            right = quietest(energy, b_start - 0.5, b_start - 0.15)
            edges.append((k, left, right))
            continue
        lo, hi = a_end - 0.02, b_start + 0.02
        cut = quietest(energy, lo, hi)
        if gap >= MIN_PAUSE_SEC or db(energy, cut) <= SILENCE_DB:
            edges.append((k, cut, cut))

    first = coarse[ranges[0][1]]["start"]
    last = coarse[ranges[-1][2] - 1]["end"]
    starts = [max(0.0, first - EDGE_PAD_SEC)] + [r for _, _, r in edges]
    ends = [l for _, l, _ in edges] + [min(duration, last + EDGE_PAD_SEC)]
    cut_after = [k for k, _, _ in edges] + [len(ranges) - 1]

    segments = []
    begin = 0
    for n, k in enumerate(cut_after):
        group = ranges[begin:k + 1]
        segments.append({
            "id": n,
            "start": round(starts[n], 3),
            "end": round(ends[n], 3),
            "sentenceIds": [g[0] for g in group],
            "spoken": [group[0][1], group[-1][2]],
        })
        begin = k + 1

    long_segments = [s for s in segments if s["end"] - s["start"] > MAX_SEGMENT_SEC]
    write_json(paths.file("segments.json"), {
        "duration": round(duration, 3),
        "segments": segments,
        "coarse": coarse,
        "anchored": anchored,
    })
    _write_diff(paths, tokens, ref, hyp, sm)

    n_anch = sum(anchored)
    print(f"[segment] {len(segments)} segments, whisper agrees on {n_anch}/{len(ref)} words "
          f"({100 * n_anch / len(ref):.1f}%), longest "
          f"{max(s['end'] - s['start'] for s in segments):.1f}s"
          + (f", {len(long_segments)} over {MAX_SEGMENT_SEC:.0f}s" if long_segments else ""))
    return {"segments": segments}


def _write_diff(paths: Paths, tokens: dict, ref: list[str], hyp: list[dict], sm: SequenceMatcher) -> None:
    lines = ["# 文本 vs 识别 差异", "",
             "左边是原文规范化后的朗读词，右边是 Whisper 识别结果（同样规范化）。",
             "规范化问题请改 `sources/<id>/overrides.json` 或 `align/normalize.py`；"
             "Whisper 自身识别错误可以忽略。", "",
             "| # | 时间 | 句子 | 原文 | 识别 |", "| --- | --- | --- | --- | --- |"]
    n = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        n += 1
        t = hyp[j1]["start"] if j1 < len(hyp) else (hyp[-1]["end"] if hyp else 0.0)
        sid = tokens["tokens"][tokens["spoken"][min(i1, len(ref) - 1)]["tokenId"]]["sentenceId"]
        ctx_l = " ".join(ref[max(0, i1 - 2):i1])
        ctx_r = " ".join(ref[i2:i2 + 2])
        left = f"{ctx_l} **{' '.join(ref[i1:i2]) or '∅'}** {ctx_r}".strip()
        right = " ".join(h["w"] for h in hyp[j1:j2]) or "∅"
        lines.append(f"| {n} | {fmt_time(t)} | {sid} | {left} | {right} |")
    lines.insert(4, f"共 {n} 处差异。\n")
    paths.file("diff.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
