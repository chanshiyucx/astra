"""Stage 1: split the transcript into paragraphs / sentences / display tokens and derive spoken words.

A *display token* is a word as written (what the page highlights). Each one carries the list of
*spoken words* it is read as, lower-case and punctuation-free, which is what the aligners see.
Writes normalized.json; the verify stage checks it against the recording and writes tokens.json.
"""

from __future__ import annotations

import re

from .common import Paths, write_json

OPEN_PUNCT = "“\"‘'([{"
CLOSE_PUNCT = "”\"’')]},.!?;:"
MARKER_RE = re.compile(r"^\[[^\]]*\]$")
CHUNK_RE = re.compile(r"\S+")
CLOCK_TIME_RE = re.compile(r"([01]?[0-9]|2[0-3]):([0-5][0-9])")
ORDINAL_RE = re.compile(r"(\d+)(?:st|nd|rd|th)")
MONEY_RE = re.compile(r"\$(\d+)(?:\.(\d\d))?")
QUANTITY_RE = re.compile(r"(\d+)(?:\.(\d+))?(%?)")
DECADE_RE = re.compile(r"(\d*[1-9]0|\d+00)'?s")

# Core text (outer punctuation stripped), case-insensitive -> spoken form.
ABBREVIATIONS = {
    "ph.d": "p h d",
    "phd": "p h d",
    "u.s": "u s",
    "eslpod.com": "e s l pod dot com",
    "eslpod": "e s l pod",
    ".com": "dot com",
    "%": "percent",  # Whisper emits "5" + "%"
    "ph": "p h",  # Whisper sometimes emits "Ph" + "D" for Ph.D.
    "a.m": "a m",
    "p.m": "p m",
    "dr": "doctor",
    "mr": "mister",
    "mrs": "missus",
    "st": "saint",
}
# Written in capitals only: lowercase "am" is the verb.
CAPITAL_ABBREVIATIONS = {"AM": "a m", "PM": "p m"}
MERIDIEM = (["a", "m"], ["p", "m"])

# Abbreviations followed by a period that never end a sentence.
TITLES = {"dr", "mr", "mrs", "st"}

ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
        "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen",
        "eighteen", "nineteen"]
TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
SCALES = [(10**9, "billion"), (10**6, "million"), (1000, "thousand"), (100, "hundred")]


def number_words(n: int, *, year: bool = False) -> list[str]:
    if year and 1100 <= n <= 2099 and not (2000 <= n <= 2009):
        hi, lo = divmod(n, 100)
        if lo == 0:
            return number_words(hi) + ["hundred"]
        return number_words(hi) + (["oh"] if lo < 10 else []) + number_words(lo)
    if n < 20:
        return [ONES[n]]
    if n < 100:
        t, o = divmod(n, 10)
        return [TENS[t]] + ([ONES[o]] if o else [])
    size, name = next(scale for scale in SCALES if n >= scale[0])
    count, rest = divmod(n, size)
    return number_words(count) + [name] + (number_words(rest) if rest else [])


ORDINAL_IRREGULAR = {"one": "first", "two": "second", "three": "third", "five": "fifth",
                     "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}


def ordinal_words(n: int) -> list[str]:
    words = number_words(n)
    last = words[-1]
    if last in ORDINAL_IRREGULAR:
        words[-1] = ORDINAL_IRREGULAR[last]
    elif last.endswith("y"):
        words[-1] = last[:-1] + "ieth"
    else:
        words[-1] = last + "th"
    return words


def money_words(dollars: int, cents: int) -> list[str]:
    """$20 -> twenty dollars, $1.50 -> one dollar and fifty cents, $0.99 -> ninety nine cents."""
    coins = number_words(cents) + ["cent" if cents == 1 else "cents"] if cents else []
    if coins and not dollars:
        return coins
    notes = number_words(dollars) + ["dollar" if dollars == 1 else "dollars"]
    return notes + (["and"] + coins if coins else [])


def decade_words(n: int) -> list[str]:
    """1990s -> nineteen nineties, 1900s -> nineteen hundreds."""
    *words, last = number_words(n, year=True)
    return words + [last[:-1] + "ies" if last.endswith("y") else last + "s"]


def numeric_words(part: str) -> list[str] | None:
    """How a number is read, or None when `part` is not written as one."""
    if m := CLOCK_TIME_RE.fullmatch(part):
        hour, minute = int(m[1]), int(m[2])
        if minute == 0:
            return number_words(hour) + ["o'clock"]
        return number_words(hour) + (["oh"] if minute < 10 else []) + number_words(minute)
    part = part.replace(",", "")
    if m := QUANTITY_RE.fullmatch(part):
        whole, fraction, percent = m.groups()
        year = len(whole) == 4 and not fraction and not percent
        words = number_words(int(whole), year=year)
        if fraction:
            words += ["point"] + [ONES[int(digit)] for digit in fraction]
        if percent:
            words.append("percent")
        return words
    if m := ORDINAL_RE.fullmatch(part):
        return ordinal_words(int(m[1]))
    if m := MONEY_RE.fullmatch(part):
        return money_words(int(m[1]), int(m[2] or 0))
    if m := DECADE_RE.fullmatch(part):
        return decade_words(int(m[1]))
    return None


def core_span(chunk: str) -> tuple[int, int]:
    """Span of the word inside a whitespace chunk, without surrounding quotes/brackets/punctuation."""
    a, b = 0, len(chunk)
    while a < b and chunk[a] in OPEN_PUNCT:
        a += 1
    while b > a and chunk[b - 1] in CLOSE_PUNCT:
        b -= 1
    return a, b


def spoken_words(core: str) -> list[str]:
    """Default spoken form of a written word (also applied to Whisper output)."""
    text = core.replace("’", "'").replace("‘", "'")
    if text in CAPITAL_ABBREVIATIONS:
        return CAPITAL_ABBREVIATIONS[text].split()
    key = text.lower().rstrip(".")
    if key in ABBREVIATIONS:
        return ABBREVIATIONS[key].split()
    words: list[str] = []
    for part in re.split(r"[-–—/]+", text):
        part = part.lower().strip("'")
        if not part:
            continue
        number = numeric_words(part)
        if number is not None:
            words += number
            continue
        cleaned = re.sub(r"[^a-z0-9']", "", part)
        if cleaned:
            words.append(cleaned)
    return words


def drop_oclock_before_meridiem(words: list[str]) -> list[int]:
    """Indexes of "o'clock" right before a.m. / p.m.: "7:00 a.m." is read "seven a m"."""
    return [i for i, w in enumerate(words) if w == "o'clock" and words[i + 1:i + 3] in MERIDIEM]


def spell(core: str) -> list[str]:
    """Letter-by-letter reading, e.g. bachelor’s -> b a c h e l o r apostrophe s."""
    out = []
    for c in core.lower():
        if c.isalpha():
            out.append(c)
        elif c in "'’":
            out.append("apostrophe")
        elif c == "-":
            out.append("hyphen")
    return out


def _ends_sentence(chunk: str, next_chunk: str | None) -> bool:
    stripped = chunk.rstrip("”\"’')]")
    if not stripped or stripped[-1] not in ".!?":
        return False
    if next_chunk is None:
        return True
    a, _ = core_span(next_chunk)
    nxt = next_chunk[a:a + 1]
    if nxt and nxt.islower():
        return False
    word = stripped.lstrip(OPEN_PUNCT).rstrip(".").lower()
    return word not in TITLES


def run(paths: Paths) -> dict:
    raw = paths.transcript.read_text(encoding="utf-8")
    paragraphs, sentences, tokens, spoken = [], [], [], []

    for para_match in re.finditer(r"[^\n]+(?:\n(?!\s*\n)[^\n]+)*", raw):
        para_text = para_match.group(0).strip()
        if not para_text:
            continue
        pid = len(paragraphs)
        para = {"id": pid, "sentenceIds": [], "marker": bool(MARKER_RE.match(para_text))}
        paragraphs.append(para)

        if para["marker"]:
            groups = [[(0, para_text)]]
        else:
            chunks = [(m.start(), m.group(0)) for m in CHUNK_RE.finditer(para_text)]
            groups, cur = [], []
            for i, (off, ch) in enumerate(chunks):
                cur.append((off, ch))
                nxt = chunks[i + 1][1] if i + 1 < len(chunks) else None
                if _ends_sentence(ch, nxt):
                    groups.append(cur)
                    cur = []
            if cur:
                groups.append(cur)

        for group in groups:
            sid = len(sentences)
            s_start = group[0][0]
            s_end = group[-1][0] + len(group[-1][1])
            sent = {
                "id": sid,
                "paragraphId": pid,
                "text": para_text[s_start:s_end],
                "tokenIds": [],
            }
            sentences.append(sent)
            para["sentenceIds"].append(sid)

            prev_core = None
            for k, (off, ch) in enumerate(group):
                if para["marker"]:
                    a, b, kind, words = 0, len(ch), "marker", []
                else:
                    a, b = core_span(ch)
                    core = ch[a:b]
                    if not any(c.isalnum() for c in core):
                        continue  # dashes and other bare punctuation stay as plain text
                    is_paren = ch.lstrip("“\"‘").startswith("(")
                    if is_paren and prev_core and core.lower() == prev_core.lower():
                        kind, words = "spell", spell(core)
                    else:
                        kind, words = "word", spoken_words(core)
                        if k + 1 < len(group) and words[-1:] == ["o'clock"]:
                            na, nb = core_span(group[k + 1][1])
                            if drop_oclock_before_meridiem(words[-1:] + spoken_words(group[k + 1][1][na:nb])):
                                words = words[:-1]
                    prev_core = core
                tid = len(tokens)
                rel = off - s_start
                tokens.append({
                    "id": tid,
                    "sentenceId": sid,
                    "text": ch[a:b],
                    "charStart": rel + a,
                    "charEnd": rel + b,
                    "kind": kind,
                    "spoken": words,
                })
                sent["tokenIds"].append(tid)
                spoken += [{"w": w, "tokenId": tid} for w in words]

    data = {"paragraphs": paragraphs, "sentences": sentences, "tokens": tokens, "spoken": spoken}
    write_json(paths.file("normalized.json"), data)
    n_spell = sum(t["kind"] == "spell" for t in tokens)
    print(f"[normalize] {len(paragraphs)} paragraphs, {len(sentences)} sentences, "
          f"{len(tokens)} tokens ({n_spell} spelled), {len(spoken)} spoken words")
    return data
