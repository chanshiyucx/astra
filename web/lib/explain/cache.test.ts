import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { expireSession, getSession, startSession } from '../access.ts'
import {
  clearExplainError,
  explainRequestKey,
  explainStore,
  mergeExplainRead,
  runExclusiveExplain,
  setExplainRequest,
  setExplanationEntry,
  snapshotLessonVersions,
  syncExplainSession,
} from './cache.ts'
import type { ExplanationEntry } from './model.ts'

const storage = new Map<string, string>()
const browser = new EventTarget()
Object.defineProperties(globalThis, {
  window: { configurable: true, value: browser },
  localStorage: {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  },
})

const entry = (sentence: number, translation: string): ExplanationEntry => ({
  sentence,
  text: `Sentence ${sentence}`,
  at: '2026-01-01T00:00:00Z',
  model: 'test-model',
  prompt: 1,
  result: { translation, chunks: [], grammar: null },
})

describe('explanation cache store', () => {
  afterEach(() => {
    const current = getSession()
    if (current) expireSession(current)
    storage.clear()
    syncExplainSession()
  })

  it('notifies subscribers on updates and keeps raced lessons out of stale reads', () => {
    startSession('token-1')
    syncExplainSession()
    let notifications = 0
    const unsub = explainStore.subscribe(() => {
      notifications++
    })
    try {
      const before = snapshotLessonVersions(['l1', 'l2'])
      // Mutate l1 before the read lands.
      const fresh = entry(1, 'fresh')
      setExplanationEntry('l1', 1, fresh)
      const stale = mergeExplainRead(before, {
        enabled: true,
        lessons: {
          l1: new Map([[1, entry(1, 'stale')]]),
          l2: new Map([[2, entry(2, 'from-server')]]),
        },
      })
      assert.deepEqual(stale, ['l1'])
      const state = explainStore.getState()
      assert.equal(state.enabled, true)
      assert.equal(state.lessons.l1?.get(1), fresh)
      assert.equal(state.lessons.l2?.get(2)?.result.translation, 'from-server')
      assert.equal(notifications, 2)
    } finally {
      unsub()
    }
  })

  it('clears cached lessons and request state when the session changes', () => {
    startSession('token-1')
    setExplanationEntry('l1', 1, entry(1, 'one'))
    setExplainRequest('l1', 1, {
      status: 'error',
      message: 'boom',
      deleting: false,
    })
    assert.equal(
      explainStore.getState().requests.get(explainRequestKey('l1', 1))?.status,
      'error',
    )
    clearExplainError('l1', 1)
    assert.equal(explainStore.getState().requests.size, 0)

    startSession('token-2')
    assert.equal(explainStore.getState().lessons.l1, undefined)
    assert.equal(explainStore.getState().enabled, null)
  })

  it('does not release a new session’s request when the old one finishes', async () => {
    startSession('same-token')
    const old = Promise.withResolvers<void>()
    const first = runExclusiveExplain('l1', 3, () => old.promise)
    startSession('same-token')
    const current = Promise.withResolvers<void>()
    let runs = 0
    const run = () => {
      runs++
      return current.promise
    }
    const second = runExclusiveExplain('l1', 3, run)
    old.resolve()
    await first
    const duplicate = runExclusiveExplain('l1', 3, run)
    current.resolve()
    await Promise.all([second, duplicate])
    assert.equal(runs, 1)
  })

  it('deduplicates concurrent actions for the same sentence', async () => {
    startSession('token-1')
    let runs = 0
    const gate = Promise.withResolvers<void>()
    const first = runExclusiveExplain('l1', 3, async () => {
      runs++
      await gate.promise
    })
    const second = runExclusiveExplain('l1', 3, async () => {
      runs++
    })
    await second
    assert.equal(runs, 1)
    gate.resolve()
    await first
  })
})
