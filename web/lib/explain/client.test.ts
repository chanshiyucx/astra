import assert from 'node:assert/strict'
import { it } from 'node:test'
import { placeRecords } from '../sentence-records.ts'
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
  const placed = placeRecords([entry], sentences)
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

it('loads explanations beyond 100 distinct lessons without duplicating requests', async (t) => {
  const ids = Array.from({ length: 205 }, (_, i) => 'lesson-' + i)
  const batches: string[][] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const batch = new URL(url, 'http://localhost').searchParams.getAll('lesson')
    batches.push(batch)
    return Response.json({
      enabled: true,
      lessons: Object.fromEntries(batch.map((id) => [id, [[6, entry]]])),
    })
  })
  const result = await fetchExplanations([...ids, ids[0]])
  assert.deepEqual(
    batches.map((batch) => batch.length),
    [100, 100, 5],
  )
  assert.deepEqual(batches.flat(), ids)
  assert.equal(result.enabled, true)
  for (const id of ids) assert.deepEqual(result.lessons[id].get(6), entry)
})

it('bounds encoded query lengths and stops queued reads after navigation', async (t) => {
  const controller = new AbortController()
  const ids = Array.from({ length: 80 }, (_, i) => '课程'.repeat(20) + i)
  const calls = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.length < 6100)
    controller.abort()
    return Response.json({ enabled: false, lessons: {} })
  })
  await assert.rejects(fetchExplanations(ids, controller.signal), {
    name: 'AbortError',
  })
  assert.ok(calls.mock.callCount() <= 2)
})
