import assert from 'node:assert/strict'
import { beforeEach, it } from 'node:test'
import { NO_DATA, recordListening, type StatsData } from './model.ts'
import {
  flushStats,
  loadStats,
  recordStretch,
  refreshStats,
  statsStore,
  stopStats,
} from './recorder.ts'
import { readRejected, saveRejected } from './storage.ts'

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
})
const signal = new AbortController().signal
const five = recordListening(NO_DATA, 'a', [0, 5000], new Date())
function reply(stats: StatsData, lessons: unknown[] = []) {
  return Response.json({ stats, lessons })
}

beforeEach(() => {
  stopStats()
  storage.clear()
  statsStore.setState(statsStore.getInitialState(), true)
})

it('rejects a stale read even after the intervening upload has finished', async (t) => {
  const slow = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
    init.method === 'POST' ? reply(five) : slow.promise,
  )
  statsStore.setState({ status: 'ready', server: NO_DATA })
  const read = loadStats(signal, true)
  recordStretch('a', [0, 5000], 10000)
  await flushStats()
  slow.resolve(reply(NO_DATA))
  await read
  assert.deepEqual(statsStore.getState().server, five)
  assert.equal(statsStore.getState().outbox, null)
})

it('replays an unconfirmed upload before reading and preserves subsequent listening', async (t) => {
  const requests: string[] = []
  const ids: string[] = []
  t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    assert.equal(init.method, 'POST')
    ids.push(JSON.parse(String(init.body)).id)
    if (ids.length === 1) throw Error('reply lost')
    return reply(five)
  })
  statsStore.setState({ status: 'ready', server: NO_DATA, pending: five })
  await flushStats()
  recordStretch('b', [0, 2100], 5000)
  stopStats()
  await statsStore.persist.rehydrate()
  await loadStats(signal)
  assert.deepEqual(requests, ['/api/stats?compact', '/api/stats?compact'])
  assert.equal(ids[0], ids[1])
  const state = statsStore.getState()
  assert.equal(state.outbox, null)
  assert.deepEqual(state.server, five)
  assert.equal(state.pending.lessons.b.ms, 2100)
})

it('does not publish an old session upload into a new session', async (t) => {
  const slow = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', () => slow.promise)
  statsStore.setState({ status: 'ready', pending: five })
  const upload = flushStats()
  stopStats()
  slow.resolve(reply(five))
  await upload
  assert.equal(statsStore.getState().server, null)
  assert.ok(statsStore.getState().outbox)
})

it('fetches sentence counts only on demand and reuses a fresh summary', async (t) => {
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url)
    return reply(five)
  })
  await loadStats(signal)
  await refreshStats(signal)
  await refreshStats(signal)
  assert.deepEqual(urls, ['/api/stats?compact', '/api/stats'])
})

it('quarantines an invalid startup batch, reads the server and accepts later uploads', async (t) => {
  t.mock.method(console, 'error', () => {})
  const rejected = { id: 'legacy', ...five }
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    if (init.method !== 'POST') return reply(NO_DATA)
    if (JSON.parse(String(init.body)).id === rejected.id) {
      return Response.json({ code: 'INVALID_STATS_DELTA' }, { status: 400 })
    }
    return reply(five)
  })
  // Existing snapshots do not have a rejected field.
  storage.set(
    'astra.stats',
    JSON.stringify({
      version: 1,
      state: { outbox: rejected, pending: NO_DATA, passes: {} },
    }),
  )
  await statsStore.persist.rehydrate()
  await loadStats(signal, true)
  const state = statsStore.getState()
  assert.equal(state.status, 'ready')
  assert.deepEqual(state.server, NO_DATA)
  assert.equal(state.outbox, null)
  assert.deepEqual(state.rejected, [rejected])
  assert.equal(
    'rejected' in JSON.parse(storage.get('astra.stats')!).state,
    false,
  )
  assert.deepEqual(JSON.parse(storage.get('astra.stats.rejected')!), [rejected])
  recordStretch('a', [0, 5000], 10000)
  await flushStats()
  assert.deepEqual(requests, [
    '/api/stats?compact',
    '/api/stats',
    '/api/stats?compact',
  ])
  assert.deepEqual(statsStore.getState().server, five)
  assert.equal(statsStore.getState().outbox, null)
  assert.deepEqual(statsStore.getState().rejected, [rejected])
})

for (const status of [400, 503]) {
  it(`retries an unclassified ${status} with the same batch id`, async (t) => {
    const ids: string[] = []
    t.mock.method(console, 'error', () => {})
    t.mock.method(
      globalThis,
      'fetch',
      async (_url: string, init: RequestInit) => {
        ids.push(JSON.parse(String(init.body)).id)
        return ids.length === 1
          ? new Response('temporary failure', { status })
          : reply(five)
      },
    )
    statsStore.setState({ pending: five })
    await loadStats(signal)
    assert.equal(statsStore.getState().status, 'error')
    assert.equal(statsStore.getState().outbox?.id, ids[0])
    assert.deepEqual(statsStore.getState().rejected, [])
    await loadStats(signal)
    assert.equal(statsStore.getState().status, 'ready')
    assert.equal(ids.length, 2)
    assert.equal(ids[0], ids[1])
  })
}

it('keeps the outbox when storage is explicitly disabled', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'NOT_CONFIGURED' }, { status: 503 }),
  )
  statsStore.setState({ pending: five })
  await loadStats(signal)
  assert.equal(statsStore.getState().status, 'off')
  assert.ok(statsStore.getState().outbox)
})

it('keeps the sentence counts on screen while an upload makes them stale', async (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const counts = [{ id: 'a', sentences: 10, heard: 4 }]
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
    init.method === 'POST' ? reply(five) : reply(NO_DATA, counts),
  )
  await loadStats(signal, true)
  assert.equal(statsStore.getState().summariesStale, false)
  recordStretch('a', [0, 5000], 10000)
  await flushStats()
  const state = statsStore.getState()
  assert.deepEqual(state.lessons, counts)
  assert.deepEqual(state.server, five)
  assert.equal(state.summariesStale, true)
  await refreshStats(signal)
  assert.equal(statsStore.getState().summariesStale, false)
})

const invalid = {
  days: {},
  lessons: { a: { ms: 1, heard: [[5, 5] as [number, number]], passes: 0 } },
}
const archive = 'astra.stats.rejected'
const primary = 'astra.stats'

async function reload() {
  const saved = storage.get(primary)!
  statsStore.setState(statsStore.getInitialState(), true)
  storage.set(primary, saved)
  await statsStore.persist.rehydrate()
}

it('restores subsequent listening even if the quarantined payload fails the shared schema', async (t) => {
  const log = t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'INVALID_STATS_DELTA' }, { status: 400 }),
  )
  statsStore.setState({ status: 'ready', server: NO_DATA, pending: invalid })
  await flushStats()
  assert.equal(log.mock.callCount(), 1)
  recordStretch('b', [0, 3000], 10000)
  await reload()
  assert.equal(statsStore.getState().pending.lessons.b.ms, 3000)
  assert.equal(storage.has(primary + '.invalid'), false)
  assert.equal(statsStore.getState().rejected.length, 1)
  assert.deepEqual(
    statsStore.getState().rejected,
    JSON.parse(storage.get(archive)!),
  )
})

it('keeps in-memory listening when the snapshot cannot be restored', async (t) => {
  storage.set(archive, JSON.stringify([{ id: 'x' }]))
  await statsStore.persist.rehydrate()
  statsStore.setState({ status: 'ready' })
  recordStretch('a', [0, 4000], 10000)
  // A different tab has a batch on disk that this tab cannot read.
  const disk = JSON.stringify({
    version: 1,
    state: { pending: NO_DATA, passes: {}, outbox: { id: 'other', ...five } },
  })
  storage.set(primary, disk)
  const read = t.mock.method(localStorage, 'getItem', (key: string) => {
    if (key === primary) throw new Error('denied')
    return storage.get(key) ?? null
  })
  // StatsSync rehydrates again after a new unlock.
  await statsStore.persist.rehydrate()
  assert.equal(statsStore.getState().pending.lessons.a.ms, 4000)
  assert.deepEqual(statsStore.getState().rejected, [{ id: 'x' }])
  storage.set(archive, '{')
  await statsStore.persist.rehydrate()
  assert.deepEqual(statsStore.getState().rejected, [])
  assert.equal(statsStore.getState().pending.lessons.a.ms, 4000)
  assert.equal(storage.get(primary), disk)
  statsStore.setState({ status: 'ready' })
  assert.equal(storage.get(primary), disk)
  read.mock.restore()
  await statsStore.persist.rehydrate()
  assert.equal(statsStore.getState().outbox?.id, 'other')
})

it('keeps new listening writable when the archive cannot be saved', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'INVALID_STATS_DELTA' }, { status: 400 }),
  )
  t.mock.method(localStorage, 'setItem', (key: string, value: string) => {
    if (key === archive) throw new DOMException('Full', 'QuotaExceededError')
    storage.set(key, value)
  })
  statsStore.setState({ status: 'ready', server: NO_DATA, pending: invalid })
  await flushStats()
  assert.equal(statsStore.getState().rejected.length, 1)
  recordStretch('b', [0, 3000], 10000)
  await reload()
  assert.equal(statsStore.getState().outbox, null)
  assert.equal(statsStore.getState().pending.lessons.b.ms, 3000)
})

it('reclaims diagnostic storage and retries the main write on quota exhaustion', async (t) => {
  storage.set(archive, JSON.stringify([{ id: 'old', ...invalid }]))
  t.mock.method(localStorage, 'setItem', (key: string, value: string) => {
    if (key === primary && storage.has(archive))
      throw new DOMException('Full', 'QuotaExceededError')
    storage.set(key, value)
  })
  recordStretch('b', [0, 3000], 10000)
  assert.equal(storage.has(archive), false)
  assert.equal(
    JSON.parse(storage.get(primary)!).state.pending.lessons.b.ms,
    3000,
  )
})

it('keeps only the latest few rejected batches', () => {
  const entries = Array.from({ length: 5 }, (_, id) => ({ id: String(id) }))
  storage.set(archive, JSON.stringify(entries))
  assert.deepEqual(readRejected(), entries.slice(-3))
  assert.deepEqual(saveRejected(entries), entries.slice(-3))
  assert.deepEqual(JSON.parse(storage.get(archive)!), entries.slice(-3))
})

it('keeps oversized diagnostics in memory without replacing the saved archive', () => {
  const previous = [{ id: 'old' }]
  saveRejected(previous)
  const entries = [
    ...previous,
    { id: 'large', payload: 'x'.repeat(128 * 1024) },
  ]
  assert.deepEqual(saveRejected(entries), entries)
  assert.deepEqual(readRejected(), previous)
})
