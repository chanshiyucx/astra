"""Stage 4: CTC forced alignment of the whole transcript (torchaudio MMS_FA) for coarse word timings.

Unlike Whisper's timestamps (often 0.2–1 s early), CTC alignment is driven by the transcript itself,
lands within tens of ms of the real onset, and maps music/silence to blank. It decides where the
audio is cut into segments; MFA then refines every word inside those segments.
"""

from __future__ import annotations

import numpy as np
import soundfile as sf

from .common import SAMPLE_RATE, Paths, decode_wav16k, read_json, write_json

CHUNK_SEC = 30.0
HOP = 320  # MMS_FA frame = 20 ms
CONTEXT_SEC = 2.0


def run(paths: Paths) -> None:
    from torchaudio.pipelines import MMS_FA

    tokens = read_json(paths.file("tokens.json"))
    words = [s["w"] for s in tokens["spoken"]]
    labels = MMS_FA.get_dict(star=None)
    emission = _emission(paths)
    frame_sec = HOP / SAMPLE_RATE

    targets, lengths = [], []
    for w in words:
        ids = [labels[c] for c in w if c in labels]
        targets += ids
        lengths.append(len(ids))
    frames = viterbi(emission, np.array(targets, dtype=np.int64))  # (L, 2): first/last frame per token
    probs = np.exp(emission)

    out, k = [], 0
    for n in lengths:
        if n == 0:
            out.append(None)
            continue
        tok = frames[k:k + n]
        tid = targets[k:k + n]
        k += n
        score = np.mean([probs[a:b + 1, t].max() for (a, b), t in zip(tok, tid)])
        out.append({
            "start": round(tok[0, 0] * frame_sec, 3),
            "end": round((tok[-1, 1] + 1) * frame_sec, 3),
            "score": round(float(score), 3),
        })
    write_json(paths.file("ctc.json"), {"frameSec": frame_sec, "words": out}, compact=True)
    sc = np.array([o["score"] for o in out if o])
    print(f"[ctc] {len(out)} words, mean score {sc.mean():.3f}, below 0.3: {(sc < 0.3).sum()}")


def _emission(paths: Paths) -> np.ndarray:
    """Frame-level log-probabilities (T, vocab), cached as emission.npy."""
    cache = paths.file("emission.npy")
    if paths.is_fresh(cache):
        return np.load(cache)
    import torch
    from torchaudio.pipelines import MMS_FA

    wav, _ = sf.read(decode_wav16k(paths), dtype="float32")
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model = MMS_FA.get_model(with_star=False).to(device).eval()

    # Emission over the whole file in overlapping chunks; keep only each chunk's central frames.
    hop = HOP
    chunk, ctx = int(CHUNK_SEC * SAMPLE_RATE), int(CONTEXT_SEC * SAMPLE_RATE)
    pieces = []
    with torch.inference_mode():
        for a in range(0, len(wav), chunk):
            lo, hi = max(0, a - ctx), min(len(wav), a + chunk + ctx)
            x = torch.from_numpy(wav[lo:hi]).unsqueeze(0).to(device)
            em, _ = model(x)
            em = torch.log_softmax(em[0].float(), dim=-1).cpu()
            keep_from = (a - lo) // hop
            keep_to = keep_from + (min(a + chunk, len(wav)) - a) // hop
            pieces.append(em[keep_from:keep_to])
    emission = torch.cat(pieces).numpy().astype(np.float32)
    np.save(cache, emission)
    return emission


def viterbi(emission: np.ndarray, targets: np.ndarray, blank: int = 0) -> np.ndarray:
    """CTC forced alignment. Returns (len(targets), 2) first/last frame index of every target token."""
    T = emission.shape[0]
    L = len(targets)
    S = 2 * L + 1
    ext = np.full(S, blank, dtype=np.int64)
    ext[1::2] = targets
    # Skipping the blank between two tokens is allowed unless they are the same label.
    can_skip = np.zeros(S, dtype=bool)
    can_skip[3::2] = targets[1:] != targets[:-1]
    if T < L:
        raise ValueError("audio too short for transcript")

    neg = -1e30
    alpha = np.full(S, neg, dtype=np.float64)
    alpha[0] = emission[0, blank]
    alpha[1] = emission[0, ext[1]]
    bp = np.zeros((T, S), dtype=np.int8)
    for t in range(1, T):
        stay = alpha
        step1 = np.concatenate(([neg], alpha[:-1]))
        step2 = np.where(can_skip, np.concatenate(([neg, neg], alpha[:-2])), neg)
        choice = np.argmax(np.stack([stay, step1, step2]), axis=0)
        best = np.maximum(np.maximum(stay, step1), step2)
        bp[t] = choice
        alpha = best + emission[t, ext]

    s = S - 1 if alpha[S - 1] >= alpha[S - 2] else S - 2
    path = np.empty(T, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = s
        s -= int(bp[t, s])

    frames = np.full((L, 2), -1, dtype=np.int64)
    tok_frames = np.nonzero(path % 2 == 1)[0]
    tok_idx = path[tok_frames] // 2
    first = np.ones(len(tok_idx), dtype=bool)
    first[1:] = tok_idx[1:] != tok_idx[:-1]
    last = np.ones(len(tok_idx), dtype=bool)
    last[:-1] = tok_idx[1:] != tok_idx[:-1]
    frames[tok_idx[first], 0] = tok_frames[first]
    frames[tok_idx[last], 1] = tok_frames[last]
    return frames
