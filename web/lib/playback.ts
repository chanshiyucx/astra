export const PREROLL_MS = 150
/** Extra margin below PREROLL_MS for MP3 frame-boundary seeks. */
export const PREROLL_SLACK_MS = 100
export const RESTART_SENTENCE_MS = 1000
export const MANUAL_SCROLL_HOLD_MS = 4000
export const GAP_MS = 800

export const prerollStart = (ms: number) => Math.max(0, ms - PREROLL_MS)

/** Highlight `target` during seek preroll until playback reaches it. */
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

export type Loop = { kind: 'sentence' | 'range'; first: number; last: number }
export type LoopState = { loop: Loop | null; pendingA: number | null }

export const NO_LOOP: LoopState = { loop: null, pendingA: null }

const inList = (i: number | null, count: number): i is number =>
  i !== null && i >= 0 && i < count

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

export function setRangeLoop(
  first: number,
  last: number,
  count: number,
): LoopState {
  return inList(first, count) && inList(last, count) && first <= last
    ? { loop: { kind: 'range', first, last }, pendingA: null }
    : NO_LOOP
}

export const exitRangeLoop = (state: LoopState): LoopState => ({
  loop: state.loop?.kind === 'range' ? null : state.loop,
  pendingA: null,
})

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

export function nextAfter(i: number, loop: Loop | null): number {
  if (loop?.kind === 'sentence') {
    return i
  }
  return loop?.kind === 'range' && i >= loop.last ? loop.first : i + 1
}
