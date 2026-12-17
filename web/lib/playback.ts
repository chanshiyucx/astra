export const PREROLL_MS = 150
/** Tolerance for MP3 frame-boundary seeks. */
export const PREROLL_SLACK_MS = 100
export const RESTART_SENTENCE_MS = 1000
export const MANUAL_SCROLL_HOLD_MS = 4000
export const GAP_MS = 800

export function prerollStart(ms: number): number {
  return Math.max(0, ms - PREROLL_MS)
}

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
/** `pick` is set while the A–B range is being chosen; its `a` is null until the first end is. */
export type LoopState = {
  loop: Loop | null
  pick: { a: number | null } | null
}

export const NO_LOOP: LoopState = { loop: null, pick: null }

function inList(i: number | null, count: number): i is number {
  return i !== null && i >= 0 && i < count
}

export function toggleSentenceLoop(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (state.loop?.kind === 'sentence' || !inList(i, count)) return NO_LOOP
  return { loop: { kind: 'sentence', first: i, last: i }, pick: null }
}

export function startLoopPick(state: LoopState): LoopState {
  return { loop: state.loop, pick: { a: null } }
}

/** Takes the next end of the range being chosen; the two can come in either order. */
export function pickLoopEnd(
  state: LoopState,
  i: number,
  count: number,
): LoopState {
  if (!state.pick) return state
  return state.pick.a === null
    ? markLoopA(state, i, count)
    : markLoopB(state, i, count)
}

export function markLoopA(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (!inList(i, count)) return state
  if (state.loop?.kind === 'range') {
    const { last } = state.loop
    return setRangeLoop(Math.min(i, last), Math.max(i, last), count)
  }
  return { loop: state.loop, pick: { a: i } }
}

export function markLoopB(
  state: LoopState,
  i: number | null,
  count: number,
): LoopState {
  if (!inList(i, count)) return state
  const a =
    state.loop?.kind === 'range' ? state.loop.first : (state.pick?.a ?? i)
  return setRangeLoop(Math.min(a, i), Math.max(a, i), count)
}

export function setRangeLoop(
  first: number,
  last: number,
  count: number,
): LoopState {
  return inList(first, count) && inList(last, count) && first <= last
    ? { loop: { kind: 'range', first, last }, pick: null }
    : NO_LOOP
}

export function exitRangeLoop(state: LoopState): LoopState {
  return {
    loop: state.loop?.kind === 'range' ? null : state.loop,
    pick: null,
  }
}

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

function startFlag({ loop, pick }: LoopState, i: number) {
  if (loop?.kind === 'range' && i === loop.first) return 'set'
  return i === pick?.a ? 'pending' : null
}

export function loopMarks(
  state: LoopState,
  i: number,
): {
  picking: boolean
  dimmed: boolean
  flagA: 'set' | 'pending' | null
  flagB: boolean
} {
  const { loop, pick } = state
  return {
    picking: pick !== null,
    // Every sentence is a candidate while choosing.
    dimmed: !pick && loop !== null && (i < loop.first || i > loop.last),
    flagA: startFlag(state, i),
    flagB: loop?.kind === 'range' && i === loop.last,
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
    if (target >= loop.first && target <= loop.last) return target
    // A restored playhead can be on either side of the range.
    return direction > 0 ? loop.first : loop.last
  }
  return Math.min(Math.max(target, 0), count - 1)
}

export function nextAfter(i: number, loop: Loop | null): number {
  if (loop?.kind === 'sentence') return i
  return loop?.kind === 'range' && i >= loop.last ? loop.first : i + 1
}
