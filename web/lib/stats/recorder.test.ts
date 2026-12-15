import assert from 'node:assert/strict'
import { beforeEach, it } from 'node:test'
import {
  applyDelta,
  NO_DATA,
  NO_STATS,
  recordListening,
  type StatsData,
  type StatsDelta,
} from './model.ts'
import { readRejected, saveRejected } from './storage.ts'

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() {
      return storage.size
    },
    key: (i: number) => [...storage.keys()][i] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
})
Object.defineProperty(globalThis, 'window', { value: new EventTarget() })

/** Held locks; the browser drops a tab's when it closes, as `close` does. */
const locks = new Set<string>()
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    async request(name: string, ...args: unknown[]) {
      const callback = args.pop() as (lock: object | null) => unknown
      if (locks.has(name)) {
        assert.ok(args.length, `${name} should only be taken if available`)
        return callback(null)
      }
      locks.add(name)
      try {
        return await callback({ name })
      } finally {
        locks.delete(name)
      }
    },
  },
})

let opened = 0
/** A page with its own copy of the recorder, sharing storage with the others. */
async function openTab() {
  const url = `./recorder.ts?tab=${++opened}`
  const tab = (await import(url)) as typeof import('./recorder.ts')
  const before = new Set(locks)
  await tab.restoreStats()
  const key = [...locks].find((name) => !before.has(name))!
  return { ...tab, key, close: () => locks.delete(key) }
}

const savedAt = (key: string) => JSON.parse(storage.get(key)!).state

const signal = new AbortController().signal
const five = recordListening(NO_DATA, 'a', 5000, new Date())
function reply(stats: StatsData) {
  return Response.json({ stats })
}

/** A server that applies uploads with the real merge. */
function fakeServer() {
  const server = { stats: NO_STATS, uploads: [] as string[], online: true }
  const fetch = async (_url: string, init: RequestInit) => {
    if (!server.online) throw Error('offline')
    if (init.method === 'POST') {
      const delta = JSON.parse(String(init.body)) as StatsDelta
      server.uploads.push(delta.id)
      server.stats = applyDelta(server.stats, delta)
    }
    return reply({ days: server.stats.days, lessons: server.stats.lessons })
  }
  return { server, fetch }
}

let tab: Awaited<ReturnType<typeof openTab>>

beforeEach(async () => {
  storage.clear()
  locks.clear()
  tab = await openTab()
})

it('waits for closed queues when reconnecting during restore', async (t) => {
  const other = await openTab()
  const outbox = { id: 'already-applied', ...five }
  other.statsStore.setState({ outbox })
  other.close()

  // The server counted the batch, but the original reply was lost.
  t.mock.method(console, 'error', () => {})
  const requests: string[] = []
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      requests.push(init.method ?? 'GET')
      return init.method === 'POST'
        ? new Response(null, { status: 503 })
        : reply(five)
    },
  )
  const restoring = tab.restoreStats()
  await tab.loadStats(signal)
  await restoring
  assert.deepEqual(requests, ['POST'])
  assert.equal(tab.statsStore.getState().server, null)
  assert.deepEqual(tab.statsStore.getState().outbox, outbox)
})

it('rejects a stale read even after the intervening upload has finished', async (t) => {
  const started = Promise.withResolvers<void>()
  const slow = Promise.withResolvers<Response>()
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return reply(five)
      started.resolve()
      return slow.promise
    },
  )
  tab.statsStore.setState({ status: 'ready', server: NO_DATA })
  const read = tab.loadStats(signal)
  await started.promise
  tab.recordStretch('a', 5000)
  await tab.flushStats()
  slow.resolve(reply(NO_DATA))
  await read
  assert.deepEqual(tab.statsStore.getState().server, five)
  assert.equal(tab.statsStore.getState().outbox, null)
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
  tab.statsStore.setState({ status: 'ready', server: NO_DATA, pending: five })
  await tab.flushStats()
  tab.recordStretch('b', 2100)
  tab.close()
  tab = await openTab()
  await tab.loadStats(signal)
  assert.deepEqual(requests, ['/api/stats', '/api/stats'])
  assert.equal(ids[0], ids[1])
  const state = tab.statsStore.getState()
  assert.equal(state.outbox, null)
  assert.deepEqual(state.server, five)
  assert.equal(state.pending.lessons.b.ms, 2100)
})

it('does not publish an old session upload into a new session', async (t) => {
  const slow = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', () => slow.promise)
  tab.statsStore.setState({ status: 'ready', pending: five })
  const upload = tab.flushStats()
  tab.stopStats()
  slow.resolve(reply(five))
  await upload
  assert.equal(tab.statsStore.getState().server, null)
  assert.ok(tab.statsStore.getState().outbox)
})

it('reads again on the stats page only once the numbers are old', async (t) => {
  const now = t.mock.method(performance, 'now', () => 1000)
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply(five))
  await tab.loadStats(signal)
  await tab.refreshStats(signal)
  assert.equal(fetch.mock.callCount(), 1)
  now.mock.mockImplementation(() => 31_001)
  await tab.refreshStats(signal)
  assert.equal(fetch.mock.callCount(), 2)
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
  const closed = `astra.stats:${crypto.randomUUID()}`
  storage.set(
    closed,
    JSON.stringify({
      version: 1,
      state: { outbox: rejected, inherited: [], pending: NO_DATA },
    }),
  )
  tab = await openTab()
  await tab.loadStats(signal)
  const state = tab.statsStore.getState()
  assert.equal(state.status, 'ready')
  assert.deepEqual(state.server, NO_DATA)
  assert.equal(state.outbox, null)
  assert.deepEqual(state.rejected, [rejected])
  assert.equal(storage.has(closed), false)
  assert.equal(storage.has(tab.key), false)
  assert.deepEqual(JSON.parse(storage.get('astra.stats.rejected')!), [rejected])
  tab.recordStretch('a', 5000)
  await tab.flushStats()
  assert.deepEqual(requests, ['/api/stats', '/api/stats', '/api/stats'])
  assert.deepEqual(tab.statsStore.getState().server, five)
  assert.equal(tab.statsStore.getState().outbox, null)
  assert.deepEqual(tab.statsStore.getState().rejected, [rejected])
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
    tab.statsStore.setState({ pending: five })
    await tab.loadStats(signal)
    assert.equal(tab.statsStore.getState().status, 'error')
    assert.equal(tab.statsStore.getState().outbox?.id, ids[0])
    assert.deepEqual(tab.statsStore.getState().rejected, [])
    await tab.loadStats(signal)
    assert.equal(tab.statsStore.getState().status, 'ready')
    assert.equal(ids.length, 2)
    assert.equal(ids[0], ids[1])
  })
}

it('keeps the outbox when storage is explicitly disabled', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'NOT_CONFIGURED' }, { status: 503 }),
  )
  tab.statsStore.setState({ pending: five })
  await tab.loadStats(signal)
  assert.equal(tab.statsStore.getState().status, 'off')
  assert.ok(tab.statsStore.getState().outbox)
})

const invalid = { days: {}, lessons: { a: { ms: -1 } } }
const archive = 'astra.stats.rejected'

async function reload() {
  tab.close()
  tab = await openTab()
}

it('restores subsequent listening even if the quarantined payload fails the shared schema', async (t) => {
  const log = t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'INVALID_STATS_DELTA' }, { status: 400 }),
  )
  tab.statsStore.setState({
    status: 'ready',
    server: NO_DATA,
    pending: invalid,
  })
  await tab.flushStats()
  assert.equal(log.mock.callCount(), 1)
  tab.recordStretch('b', 3000)
  await reload()
  assert.equal(tab.statsStore.getState().pending.lessons.b.ms, 3000)
  assert.ok(![...storage.keys()].some((key) => key.endsWith('.invalid')))
  assert.equal(tab.statsStore.getState().rejected.length, 1)
  assert.deepEqual(
    tab.statsStore.getState().rejected,
    JSON.parse(storage.get(archive)!),
  )
})

it('keeps this tab recording while the queue of a closed one cannot be read', async (t) => {
  const other = await openTab()
  other.recordStretch('b', 2000)
  other.close()
  const disk = storage.get(other.key)
  const read = t.mock.method(localStorage, 'getItem', (key: string) => {
    if (key === other.key) throw new Error('denied')
    return storage.get(key) ?? null
  })
  tab.recordStretch('a', 4000)
  // StatsSync restores again after a new unlock.
  await tab.restoreStats()
  assert.equal(storage.get(other.key), disk)
  assert.equal(savedAt(tab.key).pending.lessons.a.ms, 4000)
  read.mock.restore()
  await tab.restoreStats()
  assert.equal(storage.has(other.key), false)
  const { lessons } = savedAt(tab.key).pending
  assert.deepEqual([lessons.a.ms, lessons.b.ms], [4000, 2000])
})

it('leaves a queue from a newer version alone', async () => {
  const newer = JSON.stringify({ version: 2, state: {} })
  const key = `astra.stats:${crypto.randomUUID()}`
  storage.set(key, newer)
  await tab.restoreStats()
  tab.recordStretch('a', 4000)
  assert.equal(storage.get(key), newer)
  assert.equal(savedAt(tab.key).pending.lessons.a.ms, 4000)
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
  tab.statsStore.setState({
    status: 'ready',
    server: NO_DATA,
    pending: invalid,
  })
  await tab.flushStats()
  assert.equal(tab.statsStore.getState().rejected.length, 1)
  tab.recordStretch('b', 3000)
  await reload()
  assert.equal(tab.statsStore.getState().outbox, null)
  assert.equal(tab.statsStore.getState().pending.lessons.b.ms, 3000)
})

it('reclaims diagnostic storage and retries the main write on quota exhaustion', async (t) => {
  storage.set(archive, JSON.stringify([{ id: 'old', ...invalid }]))
  t.mock.method(localStorage, 'setItem', (key: string, value: string) => {
    if (key === tab.key && storage.has(archive))
      throw new DOMException('Full', 'QuotaExceededError')
    storage.set(key, value)
  })
  tab.recordStretch('b', 3000)
  assert.equal(storage.has(archive), false)
  assert.equal(savedAt(tab.key).pending.lessons.b.ms, 3000)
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

it('counts listening once when another tab opens before it is uploaded', async (t) => {
  const { server, fetch } = fakeServer()
  t.mock.method(globalThis, 'fetch', fetch)
  await tab.loadStats(signal)
  tab.recordStretch('a', 45000)
  const other = await openTab()
  await other.loadStats(signal)
  await tab.flushStats()
  await other.flushStats()
  assert.equal(server.stats.lessons.a.ms, 45000)
})

it('keeps the listening of every open tab', async () => {
  const other = await openTab()
  tab.recordStretch('a', 30000)
  other.recordStretch('b', 1000)
  tab.close()
  other.close()
  const { pending } = (await openTab()).statsStore.getState()
  assert.deepEqual([pending.lessons.a.ms, pending.lessons.b.ms], [30000, 1000])
})

it('confirms the batches of all closed tabs before showing a snapshot', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { server, fetch } = fakeServer()
  t.mock.method(globalThis, 'fetch', fetch)
  const other = await openTab()
  for (const [page, lesson] of [
    [tab, 'a'],
    [other, 'b'],
  ] as const) {
    await page.loadStats(signal)
    page.recordStretch(lesson, 5000)
    // The server applies the upload, but the page closes before the reply.
    void page.flushStats(true)
    page.stopStats()
    page.close()
  }
  assert.equal(server.uploads.length, 2)

  server.online = false
  const next = await openTab()
  assert.equal(next.statsStore.getState().inherited.length, 2)
  await next.loadStats(signal)
  assert.equal(next.statsStore.getState().server, null)
  // Closing again while offline still keeps both, with their ids.
  next.close()

  server.online = true
  const last = await openTab()
  await last.loadStats(signal)
  const state = last.statsStore.getState()
  assert.equal(state.status, 'ready')
  assert.equal(state.outbox, null)
  assert.deepEqual(state.inherited, [])
  assert.deepEqual(
    server.uploads.slice(2).sort(),
    server.uploads.slice(0, 2).sort(),
  )
  assert.equal(state.server?.lessons.a.ms, 5000)
  assert.equal(state.server?.lessons.b.ms, 5000)
  assert.ok(![...storage.keys()].some((key) => key.startsWith('astra.stats:')))
})

it('backs up a corrupt closed queue without deleting the original', async () => {
  const key = `astra.stats:${crypto.randomUUID()}`
  storage.set(key, '{bad json')
  await tab.restoreStats()
  assert.equal(storage.get(key), '{bad json')
  assert.equal(storage.get(`${key}.invalid`), '{bad json')
})

it('preserves a closed queue when its backup exceeds the quota', async (t) => {
  const key = `astra.stats:${crypto.randomUUID()}`
  storage.set(key, '{bad json')
  t.mock.method(localStorage, 'setItem', () => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  await tab.restoreStats()
  assert.equal(storage.get(key), '{bad json')
})
