"""Stage 5: merge fine/coarse timings back onto display tokens, emit alignment.json and qa.md."""

from __future__ import annotations

import shutil

from .common import Paths, fmt_time, read_json, write_json

MIN_WORD_SEC = 0.04
MAX_WORD_SEC = 1.5
MAX_DRIFT_SEC = 0.25


def ms(t: float | None) -> int | None:
    return None if t is None else int(round(t * 1000))


def run(paths: Paths) -> None:
    tokens = read_json(paths.file("tokens.json"))
    seg = read_json(paths.file("segments.json"))
    fine_path = paths.file("fine.json")
    fine = read_json(fine_path)["words"] if fine_path.exists() else [None] * len(tokens["spoken"])
    coarse, anchored = seg["coarse"], seg["anchored"]

    n = len(tokens["spoken"])
    # CTC is a character model: letter-by-letter spelling and expanded numbers/abbreviations
    # disagree with MFA by design, so drift is only checked on plain single words.
    plain = [tokens["tokens"][s["tokenId"]]["kind"] == "word"
             and len(tokens["tokens"][s["tokenId"]]["spoken"]) == 1 for s in tokens["spoken"]]
    times: list[list[float] | None] = [None] * n
    flags: list[set[str]] = [set() for _ in range(n)]
    for i in range(n):
        if fine[i] is not None:
            times[i] = [fine[i]["start"], fine[i]["end"]]
            if plain[i] and coarse[i] and abs(fine[i]["start"] - coarse[i]["start"]) > MAX_DRIFT_SEC:
                flags[i].add("drift")
        elif coarse[i] is not None:
            times[i] = [coarse[i]["start"], coarse[i]["end"]]
            flags[i].add("fallback")
        if not anchored[i]:
            flags[i].add("diff")

    # Interpolate anything still missing between its known neighbours.
    i = 0
    while i < n:
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < n and times[j] is None:
            j += 1
        lo = times[i - 1][1] if i > 0 else 0.0
        hi = times[j][0] if j < n else seg["duration"]
        step = max(hi - lo, 0.0) / (j - i)
        for k in range(i, j):
            times[k] = [lo + (k - i) * step, lo + (k - i + 1) * step]
            flags[k].add("interpolated")
        i = j

    by_token: dict[int, list[int]] = {}
    for idx, s in enumerate(tokens["spoken"]):
        by_token.setdefault(s["tokenId"], []).append(idx)

    sentences_out = []
    qa_rows = []
    for s in tokens["sentences"]:
        words_out = []
        for tid in s["tokenIds"]:
            t = tokens["tokens"][tid]
            idxs = by_token.get(tid, [])
            w = {"text": t["text"], "charStart": t["charStart"], "charEnd": t["charEnd"]}
            if idxs:
                start = min(times[k][0] for k in idxs)
                end = max(times[k][1] for k in idxs)
                f = set().union(*(flags[k] for k in idxs))
                dur = end - start
                if dur < MIN_WORD_SEC:
                    f.add("short")
                if dur > MAX_WORD_SEC and t["kind"] != "spell" and len(idxs) == 1:
                    f.add("long")
                w["start"], w["end"] = ms(start), ms(end)
                if t["kind"] == "spell":
                    w["spell"] = True
                if f:
                    w["flags"] = sorted(f)
                    qa_rows.append((start, s["id"], t["text"], " ".join(t["spoken"]), dur, sorted(f)))
            else:
                w["start"] = w["end"] = None
            words_out.append(w)
        timed = [w for w in words_out if w["start"] is not None]
        sentences_out.append({
            "id": s["id"],
            "paragraphId": s["paragraphId"],
            "start": timed[0]["start"] if timed else None,
            "end": timed[-1]["end"] if timed else None,
            "text": s["text"],
            "words": words_out,
        })

    audio_out = paths.file("audio.mp3")
    if not audio_out.exists() or audio_out.stat().st_size != paths.audio.stat().st_size:
        shutil.copy2(paths.audio, audio_out)

    alignment = {
        "id": paths.source_id,
        "audio": "audio.mp3",
        "duration": ms(seg["duration"]),
        "paragraphs": [{"id": p["id"], "marker": p["marker"], "sentenceIds": p["sentenceIds"]}
                       for p in tokens["paragraphs"]],
        "sentences": sentences_out,
    }
    write_json(paths.file("alignment.json"), alignment, compact=True)
    _write_qa(paths, qa_rows, n, flags, read_json(fine_path)["failedSegments"] if fine_path.exists() else [])


def _write_qa(paths: Paths, rows, n, flags, failed) -> None:
    counts: dict[str, int] = {}  # per display token
    for *_, f in rows:
        for x in f:
            counts[x] = counts.get(x, 0) + 1
    legend = {
        "diff": "原文与识别不一致的区域（看 diff.md）",
        "drift": f"MFA 与 CTC 起点相差 > {MAX_DRIFT_SEC * 1000:.0f}ms（抽查多为 CTC 偏晚，仅供参考）",
        "fallback": "MFA 未对齐，回退 CTC 时间",
        "interpolated": "两者都没有，按邻居插值",
        "short": f"时长 < {MIN_WORD_SEC * 1000:.0f}ms",
        "long": f"单词时长 > {MAX_WORD_SEC:.1f}s",
    }
    lines = ["# 对齐质检", "",
             f"朗读词 {n} 个；MFA 失败句段：{failed or '无'}。", "",
             "| 标记 | 含义 | 显示词数 |", "| --- | --- | --- |"]
    lines += [f"| {k} | {legend[k]} | {counts.get(k, 0)} |" for k in legend]
    lines += ["", "## 需要关注的词", "", "| 时间 | 句子 | 词 | 朗读 | 时长 | 标记 |",
              "| --- | --- | --- | --- | --- | --- |"]
    lines += [f"| {fmt_time(t)} | {sid} | {text} | {sp} | {d * 1000:.0f}ms | {', '.join(f)} |"
              for t, sid, text, sp, d, f in rows]
    paths.file("qa.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[build] alignment.json written; flagged tokens: {len(rows)}; " +
          ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
