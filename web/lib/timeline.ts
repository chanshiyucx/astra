import type { Sentence } from '@/lib/content'

/** A spoken word on the audio timeline, pointing back to where it is displayed. */
export type TimedWord = {
  start: number
  end: number
  sentence: number
  word: number
}

/** Spoken words in playback order. Unspoken words (stage directions) are left out. */
export function buildTimeline(sentences: Sentence[]): TimedWord[] {
  const words: TimedWord[] = []
  for (const s of sentences) {
    s.words.forEach((w, i) => {
      if (w.start != null && w.end != null) {
        words.push({ start: w.start, end: w.end, sentence: s.id, word: i })
      }
    })
  }
  return words.sort((a, b) => a.start - b.start)
}

/** A spoken sentence on the timeline, in ms. */
export type SentenceSpan = { id: number; start: number; end: number }

/** Spoken sentences in order; one without an end runs until the next one starts. */
export function buildSpans(sentences: Sentence[]): SentenceSpan[] {
  const timed = sentences.flatMap((s) =>
    s.start == null ? [] : [{ id: s.id, start: s.start, end: s.end }],
  )
  return timed.map((s, i) => ({
    id: s.id,
    start: s.start,
    end: s.end ?? timed[i + 1]?.start ?? Infinity,
  }))
}

/**
 * Index of the last start time at or before `ms` in ascending `starts`, or -1 before the first.
 * Used for words, a word stays current through the pause after it, so the highlight never flickers off.
 */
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
