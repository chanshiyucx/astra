import assert from 'node:assert/strict'
import {
  afterEach,
  beforeEach,
  describe,
  it,
  mock,
  type TestContext,
} from 'node:test'
import {
  mergeProgress,
  NO_PROGRESS,
  progressUploadSchema,
  type ProgressData,
} from './model.ts'

// Zustand captures the storage at import time. Use the actual persistence
// middleware so we can inspect what a reload would see during a request.
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
})
const { progressStore } = await import('./local.ts')
const { createProgressSync } = await import('./sync.ts')

function persisted() {
  return JSON.parse(storage.get('astra.progress')!).state
}

function session(
  t: TestContext,
  overrides: Partial<Parameters<typeof createProgressSync>[0]>,
) {
  const sync = createProgressSync({
    fetchProgress: async () => NO_PROGRESS,
    uploadProgress: async (data) => data,
    shouldStop: () => false,
    ...overrides,
  })
  t.after(sync.stop)
  return sync
}

describe('progress sync', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
    progressStore.setState(progressStore.getInitialState(), true)
  })

  afterEach(() => mock.timers.reset())

  it('flushes loop edits ahead of position uploads and retries an exit made during upload', async (t) => {
    const pending = Promise.withResolvers<ProgressData>()
    const sent: ProgressData[] = []
    session(t, {
      uploadProgress: (data) => {
        sent.push(data)
        return sent.length === 1 ? pending.promise : Promise.resolve(data)
      },
    })
    const { saveLesson, saveLoop } = progressStore.getState()
    saveLesson('a', 100)
    const range = { firstMs: 200, lastMs: 300 }
    saveLoop('a', range)
    mock.timers.tick(0)
    assert.deepEqual(sent[0].loops.a.range, range)
    saveLoop('a', null)
    mock.timers.tick(0)
    pending.resolve(sent[0])
    await Promise.resolve()
    assert.equal(sent.length, 2)
    assert.equal(sent[1].loops.a.range, null)
    assert.ok(sent[1].loops.a.at > sent[0].loops.a.at)
    assert.deepEqual(persisted().pendingLessons, ['a'])
    await Promise.resolve()
    assert.equal(persisted().dirty, false)
    assert.deepEqual(persisted().lessons, sent[0].lessons)
  })

  it('restores a pending range without creating a playback position', async (t) => {
    const range = { firstMs: 100, lastMs: 100 }
    progressStore.getState().saveLoop('a', range)
    const snapshot = storage.get('astra.progress')!
    progressStore.setState(progressStore.getInitialState(), true)
    storage.set('astra.progress', snapshot)
    await progressStore.persist.rehydrate()
    const upload = t.mock.fn(async (data: ProgressData) => data)
    await session(t, { uploadProgress: upload }).refresh(true)
    const [batch] = upload.mock.calls[0].arguments
    assert.deepEqual(batch.loops.a.range, range)
    assert.deepEqual(batch.lessons, {})
    assert.equal(batch.lesson, null)
    assert.equal(persisted().dirty, false)
  })

  it('retains older positions locally and syncs only changes after the initial batches', async (t) => {
    let remote = NO_PROGRESS
    const batches: string[][] = []
    const uploadProgress = async (data: ProgressData) => {
      batches.push(Object.keys(data.lessons))
      remote = mergeProgress(remote, progressUploadSchema.parse(data))
      return remote
    }
    const sync = session(t, { uploadProgress })
    const lessons = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => ['l' + i, { ms: i, at: i }]),
    )
    storage.set(
      'astra.progress',
      JSON.stringify({
        version: 2,
        state: { ...NO_PROGRESS, lessons, dirty: true },
      }),
    )
    await progressStore.persist.rehydrate()
    progressStore.getState().saveLesson('l500', 500)
    assert.equal(Object.keys(persisted().lessons).length, 501)
    await sync.refresh()
    assert.deepEqual(
      batches.map((batch) => batch.length),
      [500, 1],
    )
    assert.equal(Object.keys(remote.lessons).length, 501)
    assert.equal(remote.lessons.l0.ms, 0)
    assert.equal(persisted().dirty, false)
    progressStore.getState().saveLesson('l0', 5000)
    const snapshot = storage.get('astra.progress')!
    sync.stop()
    progressStore.setState(progressStore.getInitialState(), true)
    // Restore the snapshot as a new page would, without a session baseline.
    storage.set('astra.progress', snapshot)
    await progressStore.persist.rehydrate()
    const resumed = session(t, { uploadProgress })
    await resumed.refresh(true)
    assert.deepEqual(batches[2], ['l0'])
    assert.equal(remote.lessons.l0.ms, 5000)
    assert.equal(Object.keys(persisted().lessons).length, 501)
  })

  it('sends one byte-limited keepalive and retains the remaining changes for foreground sync', async (t) => {
    const ids = Array.from({ length: 501 }, (_, i) => '课'.repeat(100) + i)
    const lessons = Object.fromEntries(
      ids.map((id, i) => [id, { ms: i, at: i }]),
    )
    progressStore.setState({ lessons, pendingLessons: ids, dirty: true })
    const sent: ProgressData[] = []
    const sync = session(t, {
      uploadProgress: async (data) => {
        sent.push(data)
        return data
      },
    })
    await sync.refresh(true)
    assert.equal(sent.length, 1)
    assert.ok(Buffer.byteLength(JSON.stringify(sent[0])) <= 32 * 1024)
    const first = Object.keys(sent[0].lessons)
    assert.ok(first.length > 0)
    assert.deepEqual(first, ids.slice(0, first.length))
    assert.deepEqual(persisted().pendingLessons, ids.slice(first.length))
    assert.equal(persisted().dirty, true)
    await sync.refresh()
    assert.deepEqual(
      sent.flatMap((batch) => Object.keys(batch.lessons)),
      ids,
    )
    assert.equal(persisted().dirty, false)
  })

  it('does not resend an acknowledged batch when the next fails', async (t) => {
    t.mock.method(console, 'error', () => {})
    const ids = Array.from({ length: 501 }, (_, i) => 'l' + i)
    const lessons = Object.fromEntries(
      ids.map((id, i) => [id, { ms: i, at: i }]),
    )
    progressStore.setState({ lessons, pendingLessons: ids, dirty: true })
    const sizes: number[] = []
    const sync = session(t, {
      uploadProgress: async (data) => {
        sizes.push(Object.keys(data.lessons).length)
        if (sizes.length === 2) throw Error('offline')
        return data
      },
    })
    await sync.refresh()
    assert.deepEqual(persisted().pendingLessons, ['l500'])
    await sync.refresh()
    assert.deepEqual(sizes, [500, 1, 1])
    assert.equal(persisted().dirty, false)
  })

  it('finishes hydration with broken or malformed storage and preserves the bad copy', async () => {
    for (const bad of [
      '{',
      JSON.stringify({ version: 2, state: { lessons: null } }),
    ]) {
      storage.set('astra.progress', bad)
      await progressStore.persist.rehydrate()
      assert.equal(progressStore.persist.hasHydrated(), true)
      assert.deepEqual(progressStore.getState().lessons, {})
      assert.equal(storage.get('astra.progress.invalid'), bad)
    }
  })

  it('upgrades v3 without requeuing synced lessons or losing pending edits', async () => {
    const state = {
      lesson: { id: 'a', at: 20 },
      lessons: { a: { ms: 100, at: 20 }, b: { ms: 200, at: 10 } },
      favorites: null,
      dirty: true,
      pendingLessons: ['a'],
    }
    const key = 'astra.progress'
    storage.set(key, JSON.stringify({ version: 3, state }))
    await progressStore.persist.rehydrate()
    progressStore.setState({ remoteChecked: true })
    assert.deepEqual(JSON.parse(storage.get(key)!), {
      version: 4,
      state: { ...state, loops: {} },
    })
  })

  it('migrates legacy progress and never executes persisted store fields', async () => {
    storage.set(
      'astra.progress',
      JSON.stringify({
        version: 1,
        state: {
          lesson: 'a',
          lessons: { a: { ms: 100, at: 1 } },
          saveLesson: null,
        },
      }),
    )
    await progressStore.persist.rehydrate()
    const state = progressStore.getState()
    assert.equal(state.dirty, true)
    assert.deepEqual(state.lessons.a, { ms: 100, at: 0 })
    assert.equal(typeof state.saveLesson, 'function')
  })

  it('persists pending edits until acknowledged and resends after a reload', async (t) => {
    const pending = Promise.withResolvers<ProgressData>()
    const first = session(t, { uploadProgress: () => pending.promise })
    progressStore.getState().saveLesson('a', 2000)
    const request = first.refresh()
    assert.equal(persisted().dirty, true)
    assert.equal(persisted().revision, undefined)
    first.stop()
    await progressStore.persist.rehydrate()
    const upload = t.mock.fn(async (data: ProgressData) => data)
    const second = session(t, { uploadProgress: upload })
    await second.refresh()
    assert.equal(upload.mock.calls[0].arguments[0].lessons.a.ms, 2000)
    assert.equal(persisted().dirty, false)
    pending.resolve({ ...NO_PROGRESS, lesson: { id: 'stale', at: 9000 } })
    await request
    assert.equal(persisted().lesson.id, 'a')
  })

  it('keeps a later backwards seek dirty when an older upload succeeds', async (t) => {
    const pending = Promise.withResolvers<ProgressData>()
    const snapshots: ProgressData[] = []
    const sync = session(t, {
      uploadProgress: async (data) => {
        snapshots.push(data)
        return snapshots.length === 1 ? pending.promise : data
      },
    })
    progressStore.getState().saveLesson('a', 2000)
    const request = sync.refresh()
    progressStore.getState().saveLesson('a', 1000)
    pending.resolve(snapshots[0])
    await request
    assert.equal(persisted().dirty, true)
    mock.timers.tick(15_000)
    assert.equal(snapshots[1].lessons.a.ms, 1000)
    await Promise.resolve()
    assert.equal(persisted().dirty, false)
  })

  it('flushes immediately when a slow upload outlasts the next timer', async (t) => {
    const pending = Promise.withResolvers<ProgressData>()
    const upload = t.mock.fn((data: ProgressData) =>
      data.lesson?.id === 'a' ? pending.promise : Promise.resolve(data),
    )
    const sync = session(t, { uploadProgress: upload })
    progressStore.getState().setLesson('a')
    const request = sync.refresh()
    progressStore.getState().setLesson('b')
    mock.timers.tick(15_000)
    assert.equal(upload.mock.callCount(), 1)
    pending.resolve(upload.mock.calls[0].arguments[0])
    await request
    assert.equal(upload.mock.calls[1].arguments[0].lesson?.id, 'b')
    assert.equal(persisted().dirty, false)
  })

  it('sends the latest snapshot on hide without waiting for the normal upload', async (t) => {
    const pending = Promise.withResolvers<ProgressData>()
    const upload = t.mock.fn((data: ProgressData, keepalive: boolean) =>
      keepalive ? Promise.resolve(data) : pending.promise,
    )
    const sync = session(t, { uploadProgress: upload })
    progressStore.getState().setLesson('a')
    const request = sync.refresh()
    progressStore
      .getState()
      .saveFavorite({ lesson: 'b', sentence: 4, text: 'Hi.' })
    await sync.refresh(true)
    assert.equal(upload.mock.calls[1].arguments[1], true)
    assert.equal(upload.mock.calls[1].arguments[0].favorites?.spot?.sentence, 4)
    assert.equal(persisted().dirty, false)
    pending.reject(new Error('superseded'))
    await request
    mock.timers.tick(30_000)
    assert.equal(upload.mock.callCount(), 2)
    assert.equal(persisted().dirty, false)
  })

  it('retries failed pulls and uploads without a visibility change', async (t) => {
    t.mock.method(console, 'error', () => {})
    const fetchProgress = t.mock.fn(async () => NO_PROGRESS)
    const uploadProgress = t.mock.fn(async (data: ProgressData) => data)
    const offline = async () => {
      throw new Error('offline')
    }
    fetchProgress.mock.mockImplementationOnce(offline)
    uploadProgress.mock.mockImplementationOnce(offline)
    const sync = session(t, { fetchProgress, uploadProgress })
    await sync.refresh()
    mock.timers.tick(15_000)
    await Promise.resolve()
    assert.equal(fetchProgress.mock.callCount(), 2)
    progressStore.getState().setLesson('a')
    await sync.refresh()
    assert.equal(persisted().dirty, true)
    mock.timers.tick(15_000)
    await Promise.resolve()
    assert.equal(uploadProgress.mock.callCount(), 2)
    assert.equal(persisted().dirty, false)
  })

  it('stops retrying on an invalid token and preserves unsent changes', async (t) => {
    const uploadProgress = t.mock.fn(async () => {
      throw new Error('locked')
    })
    const sync = session(t, { uploadProgress, shouldStop: () => true })
    progressStore.getState().setLesson('a')
    await sync.refresh()
    progressStore.getState().setLesson('b')
    mock.timers.tick(120_000)
    assert.equal(uploadProgress.mock.callCount(), 1)
    assert.equal(persisted().dirty, true)
  })

  it('reclaims a lesson on the same sentence after another device switches lessons', async (t) => {
    const sync = session(t, {
      fetchProgress: async () => ({
        ...NO_PROGRESS,
        lesson: { id: 'b', at: 2000 },
      }),
    })
    const { saveLesson } = progressStore.getState()
    saveLesson('a', 1000)
    await sync.refresh()
    await sync.refresh()
    assert.equal(persisted().lesson.id, 'b')
    assert.equal(persisted().dirty, false)

    saveLesson('a', 1000)
    assert.equal(persisted().lesson.id, 'a')
    assert.equal(persisted().dirty, true)
    await sync.refresh()
    saveLesson('a', 1000)
    assert.equal(persisted().dirty, false)
  })

  it('ignores repeated saves of the same favorite spot', async (t) => {
    const upload = t.mock.fn(async (data: ProgressData) => data)
    const sync = session(t, { uploadProgress: upload })
    const spot = { lesson: 'a', sentence: 1, text: 'Hi.' }
    progressStore.getState().saveFavorite(spot)
    await sync.refresh()
    assert.equal(upload.mock.callCount(), 1)
    progressStore.getState().saveFavorite({ ...spot })
    mock.timers.tick(30_000)
    assert.equal(upload.mock.callCount(), 1)
    assert.equal(persisted().dirty, false)
    // Saving a finished playlist once marks dirty; repeating null does not.
    progressStore.getState().saveFavorite(null)
    await sync.refresh()
    assert.equal(upload.mock.callCount(), 2)
    progressStore.getState().saveFavorite(null)
    assert.equal(persisted().dirty, false)
  })

  it('keeps retry backoff when edits arrive during a failing upload', async (t) => {
    t.mock.method(console, 'error', () => {})
    const secondAttempt = Promise.withResolvers<ProgressData>()
    let calls = 0
    const uploadProgress = t.mock.fn((data: ProgressData) => {
      calls++
      if (calls === 1) return Promise.reject(new Error('offline'))
      if (calls === 2) return secondAttempt.promise
      return Promise.resolve(data)
    })
    const sync = session(t, { uploadProgress })
    progressStore.getState().setLesson('a')
    await sync.refresh()
    // First failure schedules 15s backoff; next failure will back off 30s.
    mock.timers.tick(15_000)
    assert.equal(uploadProgress.mock.callCount(), 2)
    progressStore.getState().setLesson('b')
    secondAttempt.reject(new Error('still offline'))
    await Promise.resolve()
    await Promise.resolve()
    mock.timers.tick(29_000)
    assert.equal(uploadProgress.mock.callCount(), 2)
    mock.timers.tick(1_000)
    await Promise.resolve()
    assert.equal(uploadProgress.mock.callCount(), 3)
    assert.equal(persisted().dirty, false)
  })

  it('skips store notifications when a remote pull changes nothing', async (t) => {
    const remote: ProgressData = {
      ...NO_PROGRESS,
      lesson: { id: 'a', at: 500 },
      lessons: { a: { ms: 1000, at: 500 } },
    }
    const sync = session(t, {
      fetchProgress: async () => structuredClone(remote),
    })
    await sync.refresh()
    const onChange = t.mock.fn()
    const unsubscribe = progressStore.subscribe(onChange)
    t.after(unsubscribe)
    await sync.refresh()
    assert.equal(onChange.mock.callCount(), 0)
  })
})

it('continues in memory when the browser blocks storage', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
  t.after(() => {
    Object.defineProperty(globalThis, 'localStorage', original)
  })
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('denied')
    },
  })
  await progressStore.persist.rehydrate()
  progressStore.getState().saveLesson('intro', 0)
  assert.equal(progressStore.persist.hasHydrated(), true)
  assert.equal(progressStore.getState().lessons.intro.ms, 0)
})
