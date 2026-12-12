/** Playback rules shared by the lesson page and the favorites page, kept free of React and the DOM. */

/** Start playback a little before a word or sentence so its onset is not clipped. */
export const PREROLL_MS = 150
/** A seek may land up to an MP3 frame or so earlier than asked; still count that as preroll. */
export const PREROLL_SLACK_MS = 100
/** "Previous sentence" restarts the current one if it has played this long. */
export const RESTART_SENTENCE_MS = 1000
/** After the reader scrolls by hand, stop following the audio for this long. */
export const MANUAL_SCROLL_HOLD_MS = 4000
/** Silence between one favorite sentence and the next (or the same one again, when looping). */
export const GAP_MS = 800

/** Where a seek to `ms` lands: PREROLL_MS early. */
export const prerollStart = (ms: number) => Math.max(0, ms - PREROLL_MS)

/**
 * The time to highlight at `ms` after a seek aimed at `target`: until playback reaches it,
 * the target rather than the word before it. `bounded` ends that once playback is further
 * back than a seek lands; unbounded, it lasts until the target (a new file starts at 0
 * before it can take the position).
 */
export function resolvePreroll(
  ms: number,
  target: number | null,
  bounded = true,
): { time: number; inPreroll: boolean } {
  const inPreroll =
    target !== null &&
    ms < target &&
    (!bounded || ms >= prerollStart(target) - PREROLL_SLACK_MS)
  return { time: inPreroll ? target : ms, inPreroll }
}

/**
 * The sentences being repeated, as indexes into the page's list of sentences. "sentence" (R)
 * follows the reader to whichever sentence they move to; "range" (A-B) stays put, and moving
 * outside it ends the loop.
 */
export type Loop = { kind: 'sentence' | 'range'; first: number; last: number }

/** The loop, and A while waiting for B. */
export type LoopState = { loop: Loop | null; pendingA: number | null }

export const NO_LOOP: LoopState = { loop: null, pendingA: null }

const inList = (i: number | null, count: number): i is number =>
  i !== null && i >= 0 && i < count

/** R: repeat sentence `i`, or stop repeating it. */
export function toggleSentenceLoop(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (state.loop?.kind === 'sentence' || !inList(i, count)) {
    return NO_LOOP
  }
  return { loop: { kind: 'sentence', first: i, last: i }, pendingA: null }
}

/** A: mark the start. While an A-B loop runs, move its start instead. */
export function markLoopA(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (!inList(i, count)) {
    return state
  }
  if (state.loop?.kind === 'range') {
    const { last } = state.loop
    return setRangeLoop(Math.min(i, last), Math.max(i, last), count)
  }
  return { loop: state.loop, pendingA: i }
}

/** B: mark the end and start looping. Without an A, the loop is this one sentence. */
export function markLoopB(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (!inList(i, count)) {
    return state
  }
  const a =
    state.loop?.kind === 'range' ? state.loop.first : (state.pendingA ?? i)
  return setRangeLoop(Math.min(a, i), Math.max(a, i), count)
}

/** Loop sentences `first` to `last`, as a selection in the text asks. */
export function setRangeLoop(
  first: number,
  last: number,
  count: number,
): LoopState {
  return inList(first, count) && inList(last, count) && first <= last
    ? { loop: { kind: 'range', first, last }, pendingA: null }
    : NO_LOOP
}

/** Esc: end an A-B loop, or forget a waiting A. */
export const exitRangeLoop = (state: LoopState): LoopState => ({
  loop: state.loop?.kind === 'range' ? null : state.loop,
  pendingA: null,
})

/** After moving to sentence `i`: the sentence loop follows along; leaving an A-B range ends it. */
export function followLoop(
  state: LoopState,
  i: number,
  count: number,
): LoopState {
  const { loop } = state
  if (loop?.kind === 'sentence' && i !== loop.first && inList(i, count)) {
    return { ...state, loop: { kind: 'sentence', first: i, last: i } }
  }
  if (loop?.kind === 'range' && (i < loop.first || i > loop.last)) {
    return { ...state, loop: null }
  }
  return state
}

/** How sentence `i` (-1: not spoken) shows the loop: faded outside it, A and B flags at its ends. */
export function loopMarks(
  { loop, pendingA }: LoopState,
  i: number,
): { dimmed: boolean; flagA: 'set' | 'pending' | null; flagB: boolean } {
  const range = loop?.kind === 'range'
  return {
    dimmed: loop !== null && (i < loop.first || i > loop.last),
    flagA:
      range && i === loop.first ? 'set' : i === pendingA ? 'pending' : null,
    flagB: range && i === loop.last,
  }
}

/**
 * Where prev (-1) / next (+1) go from sentence `i`, `elapsed` ms into it: back to its own start
 * if it has played a while. Inside an A-B loop they wrap around within it.
 */
export function stepSentence(
  i: number,
  elapsed: number,
  direction: -1 | 1,
  count: number,
  loop: Loop | null,
): number {
  const restart = direction < 0 && elapsed > RESTART_SENTENCE_MS
  const target = restart ? i : i + direction
  if (loop?.kind === 'range') {
    if (target > loop.last) {
      return loop.first
    }
    if (target < loop.first) {
      return loop.last
    }
    return target
  }
  return Math.min(Math.max(target, 0), count - 1)
}

/** What plays after sentence `i`: itself again, back to A, or the next one. */
export function nextAfter(i: number, loop: Loop | null): number {
  if (loop?.kind === 'sentence') {
    return i
  }
  return loop?.kind === 'range' && i >= loop.last ? loop.first : i + 1
}
