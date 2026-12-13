import assert from 'node:assert/strict'
import { it } from 'node:test'
import { geminiRetryDelay } from './retry.ts'

it('respects Retry-After seconds or skips a wait beyond the retry budget', () => {
  assert.equal(geminiRetryDelay(429, '0'), 0)
  assert.equal(geminiRetryDelay(429, '5'), 5000)
  assert.equal(geminiRetryDelay(429, '30'), null)
  assert.equal(geminiRetryDelay(429, null), 1000)
  assert.equal(geminiRetryDelay(429, 'invalid'), 1000)
})

it('handles future and expired HTTP dates without retrying early', () => {
  const date = 'Sun, 13 Dec 2026 12:00:00 GMT'
  const time = Date.parse(date)
  assert.equal(geminiRetryDelay(429, date, time - 5001), null)
  assert.equal(geminiRetryDelay(429, date, time - 2500), 2500)
  assert.equal(geminiRetryDelay(429, date, time + 1), 0)
})

it('retries server errors but skips ordinary client errors', () => {
  assert.equal(geminiRetryDelay(502, null), 0)
  assert.equal(geminiRetryDelay(400, null), null)
  assert.equal(geminiRetryDelay(403, null), null)
})
