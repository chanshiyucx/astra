"""Stage 7: put the word timings back on the displayed words; write alignment.json and report.md.

Timing per spoken word: MFA, else CTC (segment MFA could not align), else interpolated between
neighbours. report.md lists what verify changed and everything that may need a look; build returns
the number of problems (0 means the lesson is ready to publish).
"""

from __future__ import annotations

from .common import Paths, fmt_time, read_json, write_json

MIN_WORD_SEC = 0.04
MAX_WORD_SEC = 1.5
# Version of the alignment.json / catalog.json format shared with the web app; bump on breaking changes.
SCHEMA = 1


def ms(t: float) -> int:
    return int(round(t * 1000))


def run(paths: Paths) -> int:
    tokens = read_json(paths.file("tokens.json"))
    duration = read_json(paths.file("segments.json"))["duration"]
    coarse = read_json(paths.file("ctc.json"))["words"]
    mfa = read_json(paths.file("fine.json"))
    fine = mfa["words"]

    n = len(tokens["spoken"])
    times: list[list[float] | None] = [None] * n
    source = ["mfa"] * n
    for i in range(n):
        if fine[i] is not None:
            times[i] = [fine[i]["start"], fine[i]["end"]]
        elif coarse[i] is not None:
            times[i], source[i] = [coarse[i]["start"], coarse[i]["end"]], "ctc"

    i = 0
    while i < n:  # interpolate anything still missing between its known neighbours
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < n and times[j] is None:
            j += 1
        lo = times[i - 1][1] if i > 0 else 0.0
        hi = times[j][0] if j < n else duration
        step = max(hi - lo, 0.0) / (j - i)
        for k in range(i, j):
            times[k], source[k] = [lo + (k - i) * step, lo + (k - i + 1) * step], "interpolated"
        i = j

    by_token: dict[int, list[int]] = {}
    for idx, s in enumerate(tokens["spoken"]):
        by_token.setdefault(s["tokenId"], []).append(idx)

    sentences, odd_words = [], []
    for s in tokens["sentences"]:
        words = []
        for tid in s["tokenIds"]:
            t = tokens["tokens"][tid]
            w = {"text": t["text"], "charStart": t["charStart"], "charEnd": t["charEnd"],
                 "start": None, "end": None}
            idxs = by_token.get(tid, [])
            if idxs:
                start, end = min(times[k][0] for k in idxs), max(times[k][1] for k in idxs)
                w["start"], w["end"] = ms(start), ms(end)
                note = sorted({source[k] for k in idxs} - {"mfa"})
                if end - start < MIN_WORD_SEC:
                    note.append("short")
                if end - start > MAX_WORD_SEC and t["kind"] != "spell" and len(idxs) == 1:
                    note.append("long")
                if note:
                    odd_words.append((start, s["id"], t["text"], end - start, note))
            if t["kind"] == "spell":
                w["spell"] = True
            words.append(w)
        timed = [w for w in words if w["start"] is not None]
        sentences.append({
            "id": s["id"],
            "paragraphId": s["paragraphId"],
            "start": timed[0]["start"] if timed else None,
            "end": timed[-1]["end"] if timed else None,
            "text": s["text"],
            "words": words,
        })

    write_json(paths.alignment, {
        "schema": SCHEMA,
        "id": paths.lesson_id,
        "audio": paths.audio.name,
        "duration": ms(duration),
        "paragraphs": [{"id": p["id"], "marker": p["marker"], "sentenceIds": p["sentenceIds"]}
                       for p in tokens["paragraphs"]],
        "sentences": sentences,
    }, compact=True)

    diffs = read_json(paths.file("verify.json"))["differences"]
    unresolved = [d for d in diffs if d["verdict"] == "unresolved"]
    misaligned = [w for w in odd_words if {"ctc", "interpolated"} & set(w[4])]
    problems = len(mfa["failedSegments"]) + len(unresolved) + len(misaligned)
    _write_report(paths, n, diffs, mfa["failedSegments"], odd_words, problems)
    print(f"[build] alignment.json written; "
          + (f"{problems} problems, see {paths.file('report.md')}" if problems else "no problems"))
    return problems


def _write_report(paths: Paths, n: int, diffs: list[dict], failed: list[int], odd_words, problems: int) -> None:
    verdicts = {
        "spoken": "录音与原文不同，按录音对齐",
        "misheard": "整段识别听错，截段重听与原文一致，保持原文",
        "outside": "原文之外的语音（开头/结尾），不参与对齐",
        "unresolved": "无法判断，保持原文（需要关注）",
    }
    lines = [f"# {paths.lesson_id} 对齐报告", "",
             f"**{'需要关注：' + str(problems) + ' 个问题' if problems else '没有问题'}**。"
             f"朗读词 {n} 个；MFA 失败句段：{failed or '无'}。", "",
             "## 原文与录音的差异", "",
             "| 时间 | 句 | 原文 | 整段识别 | 截段重听 | 结论 |", "| --- | --- | --- | --- | --- | --- |"]
    for d in diffs:
        heard = d.get("heard")
        heard = "—" if "heard" not in d else ("（未定位）" if heard is None else " ".join(heard) or "∅")
        lines.append(f"| {fmt_time(d['time'])} | {d['sentence']} | {' '.join(d['transcript']) or '∅'} | "
                     f"{' '.join(d['whisper']) or '∅'} | {heard} | {verdicts[d['verdict']]} |")
    legend = {"ctc": "MFA 未对齐，用 CTC 时间（需要关注）", "interpolated": "没有时间，按前后插值（需要关注）",
              "short": f"时长 < {MIN_WORD_SEC * 1000:.0f}ms", "long": f"单词时长 > {MAX_WORD_SEC:.1f}s"}
    lines += ["", "## 时间可疑的词", "", *(f"- {k}：{v}" for k, v in legend.items()), "",
              "| 时间 | 句 | 词 | 时长 | 标记 |", "| --- | --- | --- | --- | --- |"]
    lines += [f"| {fmt_time(t)} | {sid} | {text} | {d * 1000:.0f}ms | {', '.join(note)} |"
              for t, sid, text, d, note in odd_words]
    paths.file("report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
