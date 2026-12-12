import { applyChange, favoritesChangeSchema } from '@/lib/favorites'
import { jsonNoStore, openFavorites } from '@/lib/favorites-store'

/** Read-modify-write retries when another device wrote in between, after a random pause. */
const ATTEMPTS = 5
const RETRY_DELAY_MS = 150

const pause = (attempt: number) =>
  new Promise((resolve) =>
    setTimeout(resolve, Math.random() * RETRY_DELAY_MS * attempt),
  )

/** Every favorite, all lessons: the file is small. */
export async function GET(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) {
    return error
  }
  return jsonNoStore((await store.read()).favorites)
}

/** Apply one change (lib/favorites.ts) and answer with the whole file as saved. */
export async function POST(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) {
    return error
  }
  const change = favoritesChangeSchema.safeParse(
    await request.json().catch(() => null),
  )
  if (!change.success) {
    return jsonNoStore({ error: 'bad request' }, 400)
  }
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i > 0) {
      await pause(i)
    }
    const { favorites, version } = await store.read()
    const next = applyChange(favorites, change.data, new Date().toISOString())
    if (await store.write(next, version)) {
      return jsonNoStore(next)
    }
  }
  return jsonNoStore({ error: 'favorites kept changing, try again' }, 409)
}
