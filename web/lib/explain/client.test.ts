import assert from 'node:assert/strict'
import { it } from 'node:test'
import { placeFavorites } from '../favorites/model.ts'
import {
  deleteExplanation,
  fetchExplanations,
  requestExplanation,
} from './client.ts'

const entry = {
  sentence: 6,
  text: 'Let me tell you a little about myself.',
  at: '2026-12-13T10:00:00Z',
  model: 'test',
  prompt: 1,
  result: { translation: '简单介绍一下我自己。', chunks: [], grammar: null },
}

it('does not attach an explanation to a different favorite with identical text', async (t) => {
  const sentences = [6, 120].map((id) => ({ id, text: entry.text }))
  const placed = placeFavorites([entry], sentences)
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ enabled: true, lessons: { lesson: [...placed] } }),
  )
  const { lessons } = await fetchExplanations(['lesson'])
  assert.deepEqual(lessons.lesson.get(6), entry)
  assert.equal(lessons.lesson.has(120), false)
})

it('looks up a moved explanation by current id but deletes by saved id and text', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ enabled: true, lessons: { lesson: [[7, entry]] } }),
  )
  const { lessons } = await fetchExplanations(['lesson'])
  await deleteExplanation('lesson', lessons.lesson.get(7)!)
  const [, init] = fetch.mock.calls[1].arguments
  assert.equal(init?.method, 'DELETE')
  assert.deepEqual(JSON.parse(String(init?.body)), {
    lesson: 'lesson',
    sentence: 6,
    text: entry.text,
  })
})

it('distinguishes a new explanation from a cache hit, regeneration and failure', async (t) => {
  const replies = [
    Response.json({ entry, created: true }),
    Response.json({ entry, created: false }),
    Response.json({ entry, created: false }),
    new Response(null, { status: 502 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift()!)
  assert.equal((await requestExplanation('lesson', 6)).created, true)
  assert.equal((await requestExplanation('lesson', 6)).created, false)
  assert.equal((await requestExplanation('lesson', 6, true)).created, false)
  await assert.rejects(requestExplanation('lesson', 6), /502/)
})
