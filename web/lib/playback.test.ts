import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  exitRangeLoop,
  followLoop,
  loopMarks,
  markLoopA,
  markLoopB,
  nextAfter,
  NO_LOOP,
  pickLoopEnd,
  PREROLL_MS,
  PREROLL_SLACK_MS,
  resolvePreroll,
  RESTART_SENTENCE_MS,
  setRangeLoop,
  startLoopPick,
  stepSentence,
  toggleSentenceLoop,
  type Loop,
  type LoopState,
} from './playback.ts'

const range = (first: number, last: number): Loop => ({
  kind: 'range',
  first,
  last,
})

describe('resolvePreroll', () => {
  it('highlights the target from where a seek lands until playback reaches it', () => {
    const target = 10_000
    const landed = target - PREROLL_MS
    assert.deepEqual(resolvePreroll(landed, target), {
      time: target,
      inPreroll: true,
    })
    assert.equal(
      resolvePreroll(landed - PREROLL_SLACK_MS, target).inPreroll,
      true,
    )
    assert.deepEqual(resolvePreroll(target, target), {
      time: target,
      inPreroll: false,
    })
  })

  it('lets go once playback is further back, unless unbounded', () => {
    const far = 10_000 - PREROLL_MS - PREROLL_SLACK_MS - 1
    assert.equal(resolvePreroll(far, 10_000).inPreroll, false)
    assert.equal(resolvePreroll(0, 10_000, false).inPreroll, true)
    assert.deepEqual(resolvePreroll(500, null), { time: 500, inPreroll: false })
  })
})

describe('loops', () => {
  it('R toggles a one-sentence loop, which follows the reader', () => {
    const on = toggleSentenceLoop(NO_LOOP, 2, 5)
    assert.deepEqual(on.loop, { kind: 'sentence', first: 2, last: 2 })
    assert.deepEqual(followLoop(on, 4, 5).loop, {
      kind: 'sentence',
      first: 4,
      last: 4,
    })
    assert.equal(toggleSentenceLoop(on, 2, 5), NO_LOOP)
    assert.equal(toggleSentenceLoop(NO_LOOP, null, 5), NO_LOOP)
  })

  it('A then B loops the sentences between them, in either order', () => {
    const a = markLoopA(NO_LOOP, 4, 10)
    assert.deepEqual(a.pick, { a: 4 })
    assert.deepEqual(markLoopB(a, 1, 10), { loop: range(1, 4), pick: null })
    assert.deepEqual(markLoopB(NO_LOOP, 3, 10).loop, range(3, 3))
  })

  it('takes the two picked sentences as the ends, in either order', () => {
    const pick = (state: LoopState, ...picks: number[]) =>
      picks.reduce((s, i) => pickLoopEnd(s, i, 10), state)
    const start = startLoopPick(NO_LOOP)
    assert.deepEqual(pick(start, 4), { loop: null, pick: { a: 4 } })
    assert.deepEqual(pick(start, 4, 6), { loop: range(4, 6), pick: null })
    assert.deepEqual(pick(start, 6, 4).loop, range(4, 6))
    assert.deepEqual(pick(start, 4, 4).loop, range(4, 4))
    assert.equal(pick(NO_LOOP, 4), NO_LOOP)
    // The A key and a click work on the same range.
    assert.deepEqual(pick(markLoopA(NO_LOOP, 2, 10), 5).loop, range(2, 5))
  })

  it('keeps the sentence loop while choosing, without fading the text', () => {
    const sentence = toggleSentenceLoop(NO_LOOP, 2, 10)
    const picking = startLoopPick(sentence)
    assert.equal(loopMarks(sentence, 5).dimmed, true)
    assert.equal(loopMarks(picking, 5).dimmed, false)
    assert.equal(loopMarks(picking, 5).picking, true)
    assert.deepEqual(exitRangeLoop(picking), sentence)
  })

  it('A during an A-B loop moves its start; leaving the range ends it', () => {
    const ab = setRangeLoop(2, 5, 10)
    assert.deepEqual(markLoopA(ab, 4, 10).loop, range(4, 5))
    assert.deepEqual(markLoopA(ab, 7, 10).loop, range(5, 7))
    assert.equal(followLoop(ab, 3, 10), ab)
    assert.equal(followLoop(ab, 6, 10).loop, null)
    assert.deepEqual(exitRangeLoop(ab), NO_LOOP)
  })

  it('refuses a range outside the list', () => {
    assert.equal(setRangeLoop(3, 2, 10), NO_LOOP)
    assert.equal(setRangeLoop(0, 10, 10), NO_LOOP)
  })

  it('marks the text: faded outside, flags at the ends, A outlined while waiting', () => {
    const ab = setRangeLoop(2, 4, 10)
    assert.deepEqual(loopMarks(ab, 2), {
      picking: false,
      dimmed: false,
      flagA: 'set',
      flagB: false,
    })
    assert.deepEqual(loopMarks(ab, 4), {
      picking: false,
      dimmed: false,
      flagA: null,
      flagB: true,
    })
    assert.equal(loopMarks(ab, -1).dimmed, true)
    assert.equal(loopMarks(markLoopA(NO_LOOP, 6, 10), 6).flagA, 'pending')
  })
})

describe('stepSentence', () => {
  it('restarts the sentence once it has played a while, else moves by one', () => {
    assert.equal(stepSentence(3, RESTART_SENTENCE_MS + 1, -1, 10, null), 3)
    assert.equal(stepSentence(3, 0, -1, 10, null), 2)
    assert.equal(stepSentence(3, 5000, 1, 10, null), 4)
  })

  it('stays inside the list', () => {
    assert.equal(stepSentence(0, 0, -1, 10, null), 0)
    assert.equal(stepSentence(9, 0, 1, 10, null), 9)
  })

  it('enters a restored range at A going forward and B going backward', () => {
    const loop = range(3, 5)
    for (const current of [0, 7]) {
      assert.equal(stepSentence(current, 0, 1, 10, loop), 3)
      assert.equal(stepSentence(current, 0, -1, 10, loop), 5)
    }
  })

  it('wraps around inside an A-B loop, at the ends of the list too', () => {
    assert.equal(stepSentence(0, 0, -1, 5, range(0, 2)), 2)
    assert.equal(stepSentence(4, 0, 1, 5, range(2, 4)), 2)
    assert.equal(stepSentence(3, 0, 1, 10, range(2, 5)), 4)
  })
})

describe('nextAfter', () => {
  it('repeats a sentence loop, wraps an A-B loop, else moves on', () => {
    assert.equal(nextAfter(3, { kind: 'sentence', first: 3, last: 3 }), 3)
    assert.equal(nextAfter(5, range(2, 5)), 2)
    assert.equal(nextAfter(3, range(2, 5)), 4)
    assert.equal(nextAfter(3, null), 4)
  })
})
