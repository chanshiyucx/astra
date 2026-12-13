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
})
