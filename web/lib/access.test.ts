import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  expireSession,
  getSession,
  startSession,
  subscribeSession,
} from './access.ts'
import { callApi, isNotConfigured, isUnauthorized } from './api-client.ts'
import { NO_FAVORITES } from './favorites/model.ts'

const key = 'astra.favorites-token'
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

describe('shared access token', () => {
  afterEach(() => {
    const session = getSession()
    if (session) expireSession(session)
    storage.clear()
  })

  it('reuses verified favorites and sends the token with subsequent requests', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({}),
    )
    startSession('valid', NO_FAVORITES)
    assert.equal(storage.get(key), 'valid')
    assert.equal(getSession()?.initialFavorites, NO_FAVORITES)
    await callApi('/api/stats')
    const [, init] = fetch.mock.calls[0].arguments
    assert.equal(
      new Headers(init?.headers).get('Authorization'),
      'Bearer valid',
    )
  })

  for (const path of ['favorites', 'progress', 'stats']) {
    it(`locks the whole session on a current /api/${path} 401`, async (t) => {
      startSession('expired', NO_FAVORITES)
      const notify = t.mock.fn()
      t.after(subscribeSession(notify))
      t.mock.method(
        globalThis,
        'fetch',
        async () => new Response(null, { status: 401 }),
      )
      await assert.rejects(callApi('/api/' + path), isUnauthorized)
      assert.equal(getSession(), null)
      assert.equal(storage.has(key), false)
      assert.equal(notify.mock.callCount(), 1)
    })
  }

  it('ignores a late 401 even when the new session uses the same token', async (t) => {
    const pending = Promise.withResolvers<Response>()
    t.mock.method(globalThis, 'fetch', () => pending.promise)
    startSession('valid', NO_FAVORITES)
    const request = callApi('/api/progress')
    startSession('valid', NO_FAVORITES)
    const next = getSession()
    pending.resolve(new Response(null, { status: 401 }))
    await assert.rejects(request, isUnauthorized)
    assert.equal(getSession(), next)
    assert.equal(storage.get(key), 'valid')
  })

  it('keeps the session on rejected form submissions and temporary failures', async (t) => {
    startSession('valid', NO_FAVORITES)
    const current = getSession()
    let status = 401
    t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(null, { status }),
    )
    await assert.rejects(
      callApi('/api/favorites', { token: 'wrong' }),
      isUnauthorized,
    )
    status = 503
    await assert.rejects(
      callApi('/api/favorites'),
      (error: unknown) => !isNotConfigured(error),
    )
    assert.equal(getSession(), current)
  })

  it('only treats an explicit configuration response as disabled', async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ code: 'NOT_CONFIGURED' }, { status: 503 }),
    )
    await assert.rejects(callApi('/api/progress'), isNotConfigured)
  })

  it('observes changes from other tabs, including clearing all storage', (t) => {
    const notify = t.mock.fn()
    t.after(subscribeSession(notify))
    storage.set(key, 'other')
    browser.dispatchEvent(Object.assign(new Event('storage'), { key }))
    assert.equal(getSession()?.token, 'other')
    storage.clear()
    browser.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
    assert.equal(getSession(), null)
    assert.equal(notify.mock.callCount(), 2)
  })

  it('keeps an in-memory session if storage writes fail', (t) => {
    t.mock.method(localStorage, 'setItem', () => {
      throw new Error('disabled')
    })
    startSession('valid', NO_FAVORITES)
    assert.equal(getSession()?.token, 'valid')
    assert.equal(storage.size, 0)
  })
})
