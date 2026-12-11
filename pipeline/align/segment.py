"""Stage 5: cut the audio into sentence segments for MFA.

Cuts use CTC word timings and sit at the quietest 10 ms frame of a real pause, so no word is split;
sentences without a pause between them stay in one segment. Long gaps (music) are left out.
"""

from __future__ import annotations

import numpy as np
import soundfile as sf

from .common import SAMPLE_RATE, Paths, decode_wav16k, read_json, write_json

MAX_SEGMENT_SEC = 40.0    # only reported; MFA copes with longer segments
EDGE_PAD_SEC = 0.5        # extra audio before the first / after the last word of the file
LONG_GAP_SEC = 1.5        # a gap this long between sentences is treated as non-speech
MIN_PAUSE_SEC = 0.15      # CTC gap that is a pause even if the energy dip is shallow
SILENCE_DB = -40.0        # frame energy (dBFS) that counts as silence for a cut
FRAME = 160               # 10 ms hop at 16 kHz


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
    coarse = read_json(paths.file("ctc.json"))["words"]
    wav, sr = sf.read(decode_wav16k(paths), dtype="float32")
    assert sr == SAMPLE_RATE
    duration = len(wav) / SAMPLE_RATE
    energy = frame_energy(wav)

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
        left_word = coarse[ranges[k][2] - 1]
        right_word = coarse[ranges[k + 1][1]]
        if left_word is None or right_word is None:
            continue  # Keep both sentences together so MFA gets all the speech at this boundary.
        a_end = left_word["end"]
        b_start = right_word["start"]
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

    first_word = coarse[ranges[0][1]]
    last_word = coarse[ranges[-1][2] - 1]
    first_start = max(0.0, first_word["start"] - EDGE_PAD_SEC) if first_word is not None else 0.0
    last_end = min(duration, last_word["end"] + EDGE_PAD_SEC) if last_word is not None else duration
    starts = [first_start] + [r for _, _, r in edges]
    ends = [l for _, l, _ in edges] + [last_end]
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
    write_json(paths.file("segments.json"), {"duration": round(duration, 3), "segments": segments})
    print(f"[segment] {len(segments)} segments, longest "
          f"{max(s['end'] - s['start'] for s in segments):.1f}s"
          + (f", {len(long_segments)} over {MAX_SEGMENT_SEC:.0f}s" if long_segments else ""))
    return {"segments": segments}

