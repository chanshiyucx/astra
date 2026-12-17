"""Stage 3: check the transcript against the recording and follow the recording where they differ.

Whisper's result for the whole file is compared with the transcript. Every place where they disagree
is cut out with a few words of context and transcribed again on its own:
  - the clip agrees with the transcript      -> Whisper misheard the long file: keep the transcript.
  - the clip agrees with the whole-file result -> the speaker really said something else ("were" for
    "are", "twenty sixteen" for "2017"): align to what was said.
  - anything else                             -> unresolved: keep the transcript, list it in the report.
Only the spoken words the aligners look for change; the displayed text is never touched.
Reads normalized.json, writes tokens.json (the corrected copy) and verify.json (every decision).
"""

from __future__ import annotations

from difflib import SequenceMatcher

import soundfile as sf

from .asr import MODEL, PROMPT
from .common import SAMPLE_RATE, Paths, decode_wav16k, read_json, write_json
from .normalize import (CLOCK_TIME_RE, CLOSE_PUNCT, core_span, drop_oclock_before_meridiem,
                        numeric_words, spoken_words)

MIN_ANCHOR_BLOCK = 2  # agreeing runs shorter than this are part of the surrounding difference
MAX_FIX_WORDS = 6     # larger differences (missing or extra passages) are reported, never applied
CONTEXT_WORDS = 4     # words of agreeing speech kept on each side of a clip
PAD_SEC = 1.0         # extra audio around a clip; Whisper's word times can be early or late


def to_words(texts) -> list[str]:
    """Whisper text pieces -> spoken words, normalised exactly like the transcript."""
    out = []
    for text in texts:
        for chunk in text.split():
            a, b = core_span(chunk)
            out += spoken_words(chunk[a:b])
    drop = set(drop_oclock_before_meridiem(out))
    return [w for i, w in enumerate(out) if i not in drop]


def hyp_words(asr: dict) -> list[dict]:
    """Whisper's words, normalised; a word that expands to several gets its time split evenly."""
    out = []
    previous_text = ""
    entries = asr["words"]
    for i, w in enumerate(entries):
        text = w["text"]
        parts = to_words([text])
        # "1,250" + "%" is a quantity, not a year. Keep percent on its own timestamp.
        if i + 1 < len(entries) and entries[i + 1]["text"].lstrip().startswith("%"):
            quantity = numeric_words(text.strip() + "%")
            if quantity:
                parts = quantity[:-1]
        if text.startswith((".", ":")):
            # Whisper can split a time into "7" and ".30.". Keep each entry's timestamps.
            clock = f"{previous_text}:{text[1:].rstrip(CLOSE_PUNCT)}"
            if CLOCK_TIME_RE.fullmatch(clock):
                parts = spoken_words(clock)[len(spoken_words(previous_text)):]
        previous_text = text
        start = w["start"]
        if parts[:1] == ["clock"] and text.startswith(("'", "’")) and out and out[-1]["w"] == "o":
            # And "o'clock" into "o" and "'clock": one word again, over both entries.
            start = out.pop()["start"]
            parts = ["o'clock"] + parts[1:]
        step = (w["end"] - start) / max(len(parts), 1)
        for k, p in enumerate(parts):
            out.append({"w": p, "start": start + k * step, "end": start + (k + 1) * step})
    drop = set(drop_oclock_before_meridiem([o["w"] for o in out]))
    return [o for i, o in enumerate(out) if i not in drop]


def differences(ref: list[str], hyp: list[str]) -> list[tuple[int, int, int, int]]:
    """Non-matching (i1, i2, j1, j2) ranges, merged across agreeing runs too short to trust."""
    out: list[list[int]] = []
    ops = SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes()
    for k, (tag, i1, i2, j1, j2) in enumerate(ops):
        if tag == "equal":
            continue
        gap = ops[k - 1] if k > 0 else None
        if out and gap and gap[0] == "equal" and gap[2] - gap[1] < MIN_ANCHOR_BLOCK:
            out[-1][1], out[-1][3] = i2, j2
        else:
            out.append([i1, i2, j1, j2])
    return [tuple(d) for d in out]


def clip_window(hyp: list[dict], j1: int, j2: int, duration: float) -> tuple[float, float]:
    a = hyp[max(0, j1 - CONTEXT_WORDS)]["start"]
    b = hyp[min(len(hyp), j2 + CONTEXT_WORDS) - 1]["end"]
    return max(0.0, a - PAD_SEC), min(duration, b + PAD_SEC)


def heard_in_clip(ref: list[str], i1: int, i2: int, clip: list[str]) -> list[str] | None:
    """What the clip has between the transcript words just before and just after ref[i1:i2]."""
    lo = max(0, i1 - CONTEXT_WORDS - 4)
    ctx = ref[lo:i2 + CONTEXT_WORDS + 4]
    p1, p2 = i1 - lo, i2 - lo
    left = right = None
    for a, b, n in SequenceMatcher(None, ctx, clip, autojunk=False).get_matching_blocks():
        if a < p1 <= a + n:   # block holds the word before the difference
            left = b + p1 - a
        if a <= p2 < a + n:   # block holds the word after it
            right = b + p2 - a
    if left is None or right is None or left > right:
        return None
    return clip[left:right]


def run(paths: Paths) -> dict:
    import mlx_whisper

    data = read_json(paths.file("normalized.json"))
    ref = [s["w"] for s in data["spoken"]]
    hyp = hyp_words(read_json(paths.file("asr.json")))
    diffs = differences(ref, [h["w"] for h in hyp])
    wav, _ = sf.read(decode_wav16k(paths), dtype="float32")
    duration = len(wav) / SAMPLE_RATE
    sentence_of = [data["tokens"][s["tokenId"]]["sentenceId"] for s in data["spoken"]]

    decisions = []
    fixes: dict[int, list[str]] = {}   # ref index -> words spoken instead of ref[i]
    inserts: dict[int, list[str]] = {}  # ref index -> words spoken before ref[i] (len(ref): at the end)
    for i1, i2, j1, j2 in diffs:
        said = [h["w"] for h in hyp[j1:j2]]
        d = {"sentence": sentence_of[min(i1, len(ref) - 1)], "transcript": ref[i1:i2], "whisper": said}
        if i1 == i2 and i1 in (0, len(ref)):
            d["verdict"] = "outside"  # speech before/after the transcript (intro, ads): not aligned
            d["time"] = round(hyp[j1]["start"], 3)
            decisions.append(d)
            continue
        start, end = clip_window(hyp, j1, j2, duration)
        piece = wav[int(start * SAMPLE_RATE):int(end * SAMPLE_RATE)]
        clip_text = mlx_whisper.transcribe(piece, path_or_hf_repo=MODEL, language="en",
                                           initial_prompt=PROMPT, verbose=None)["text"]
        heard = heard_in_clip(ref, i1, i2, to_words([clip_text]))
        d.update(time=round(hyp[j1]["start"] if j1 < len(hyp) else start, 3),
                 clip=[round(start, 3), round(end, 3)], heard=heard)
        if heard == ref[i1:i2]:
            d["verdict"] = "misheard"
        elif heard == said and max(i2 - i1, len(said)) <= MAX_FIX_WORDS:
            d["verdict"] = "spoken"
            if i1 == i2:
                inserts[i1] = said
            else:
                for i in range(i1, i2):
                    fixes[i] = []
                for k, w in enumerate(said):  # spread the spoken words over the written ones in order
                    fixes[i1 + k * (i2 - i1) // len(said)].append(w)
        else:
            d["verdict"] = "unresolved"
        decisions.append(d)

    # Rebuild the spoken-word stream; inserted words belong to the following token (or the last one).
    spoken = []
    for i in range(len(ref) + 1):
        if i in inserts:
            owner = data["spoken"][min(i, len(ref) - 1)]["tokenId"]
            spoken += [{"w": w, "tokenId": owner} for w in inserts[i]]
        if i < len(ref):
            words = fixes.get(i, [ref[i]])
            spoken += [{"w": w, "tokenId": data["spoken"][i]["tokenId"]} for w in words]
    for t in data["tokens"]:
        t["spoken"] = []
    for s in spoken:
        data["tokens"][s["tokenId"]]["spoken"].append(s["w"])
    data["spoken"] = spoken
    write_json(paths.file("tokens.json"), data)
    write_json(paths.file("verify.json"), {"differences": decisions})

    agree = len(ref) - sum(i2 - i1 for i1, i2, _, _ in diffs)
    counts = {v: sum(d["verdict"] == v for d in decisions) for v in ("spoken", "misheard", "outside", "unresolved")}
    print(f"[verify] whisper agrees on {agree}/{len(ref)} words; {len(diffs)} differences: "
          + ", ".join(f"{k} {v}" for k, v in counts.items() if v))
    return counts
