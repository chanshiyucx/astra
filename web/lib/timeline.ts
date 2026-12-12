import type { ReaderSentence } from './schema.ts'

export type TimedWord = {
  start: number
  span: number
  sentence: number
  word: number
}

export function buildTimeline(sentences: ReaderSentence[]) {
  const spans = buildSpans(sentences)
  const spanIndex = new Map(spans.map((s, i) => [s.id, i]))
  const words: TimedWord[] = []
  for (const s of sentences) {
    const span = spanIndex.get(s.id)
    if (span === undefined) {
      continue
    }
    s.words.forEach((w, i) => {
      if (w.start !== null) {
        words.push({ start: w.start, span, sentence: s.id, word: i })
      }
    })
  }
  words.sort((a, b) => a.start - b.start)
  const starts = words.map((w) => w.start)
  const wordAt = (ms: number): TimedWord | undefined =>
    words[indexAt(starts, ms)]
  return {
    spans,
    spanIndex,
    wordAt,
    matchesSentence(ms: number, currentStart: number | undefined) {
      // Re-alignment can leave a saved time before the first timed word.
      const word = wordAt(ms)
      return word !== undefined && spans[word.span].start === currentStart
    },
  }
}

export type SentenceSpan = { id: number; start: number; end: number }

function buildSpans(sentences: ReaderSentence[]): SentenceSpan[] {
  const timed = sentences.flatMap((s) =>
    s.start === null ? [] : [{ id: s.id, start: s.start, end: s.end }],
  )
  return timed.map((s, i) => ({
    id: s.id,
    start: s.start,
    end: s.end ?? timed[i + 1]?.start ?? Infinity,
  }))
}

/** Index of the last start at or before `ms`, or -1. */
export function indexAt(starts: number[], ms: number): number {
  let lo = 0
  let hi = starts.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= ms) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

export function formatTime(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
