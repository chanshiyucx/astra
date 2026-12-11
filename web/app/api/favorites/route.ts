import { NextResponse } from 'next/server'
import { applyChange, favoritesChangeSchema } from '@/lib/favorites'
import { checkToken, favoritesStore } from '@/lib/favorites-store'

/** Read-modify-write retries when another device wrote in between, after a random pause. */
const ATTEMPTS = 5
const RETRY_DELAY_MS = 150

const pause = (attempt: number) =>
  new Promise((resolve) =>
    setTimeout(resolve, Math.random() * RETRY_DELAY_MS * attempt),
  )

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

/** The store, or the response to send instead: 503 while favorites are off, 401 without the token. */
async function open(request: Request) {
  const store = favoritesStore()
  if (!store) {
    return { error: reply({ error: 'favorites are not configured' }, 503) }
  }
  if (!(await checkToken(request))) {
    return { error: reply({ error: 'wrong or missing token' }, 401) }
  }
  return { store }
}

/** Every favorite, all lessons: the file is small. */
export async function GET(request: Request) {
  const { store, error } = await open(request)
  if (error) {
    return error
  }
  return reply((await store.read()).favorites)
}

/** Apply one change (lib/favorites.ts) and answer with the whole file as saved. */
export async function POST(request: Request) {
  const { store, error } = await open(request)
  if (error) {
    return error
  }
  const change = favoritesChangeSchema.safeParse(
    await request.json().catch(() => null),
  )
  if (!change.success) {
    return reply({ error: 'bad request' }, 400)
  }
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i > 0) {
      await pause(i)
    }
    const { favorites, version } = await store.read()
    const next = applyChange(favorites, change.data, new Date().toISOString())
    if (await store.write(next, version)) {
      return reply(next)
    }
  }
  return reply({ error: 'favorites kept changing, try again' }, 409)
}
