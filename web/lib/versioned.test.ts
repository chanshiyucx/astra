import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { commitWithRetry, type VersionedStore } from './versioned.ts'

describe('commitWithRetry', () => {
  it('skips writing when the change is a no-op', async () => {
    let writes = 0
    const current = { count: 1 }
    const store: VersionedStore<{ count: number }> = {
      async read() {
        return { value: current, version: 'v1' }
      },
      async write() {
        writes += 1
        return true
      },
    }

    const result = await commitWithRetry(store, (value) => value)
    assert.equal(result, current)
    assert.equal(writes, 0)
  })

  it('retries stale version conflicts and preserves concurrent edits', async () => {
    let version = 1
    let data = { items: [] as string[] }
    let conflictsLeft = 2
    const waits: number[] = []

    const store: VersionedStore<{ items: string[] }> = {
      async read() {
        return { value: data, version: String(version) }
      },
      async write(next, expected) {
        if (conflictsLeft > 0) {
          conflictsLeft -= 1
          version += 1
          data = { items: [...data.items, `other-${version}`] }
          return false
        }
        if (expected !== String(version)) return false
        version += 1
        data = next
        return true
      },
    }

    const saved = await commitWithRetry(
      store,
      (current) => ({ items: [...current.items, 'mine'] }),
      {
        wait: async (attempt) => {
          waits.push(attempt)
        },
      },
    )

    assert.deepEqual(waits, [1, 2])
    assert.deepEqual(saved, { items: ['other-2', 'other-3', 'mine'] })
  })

  it('returns null once retry attempts are exhausted', async () => {
    const store: VersionedStore<{ count: number }> = {
      async read() {
        return { value: { count: 0 }, version: 'v1' }
      },
      async write() {
        return false
      },
    }

    const saved = await commitWithRetry(
      store,
      (current) => ({ count: current.count + 1 }),
      { attempts: 3, wait: async () => {} },
    )
    assert.equal(saved, null)
  })
})
