import { favoritesChangeSchema } from '@/lib/favorites/model'
import { openFavorites } from '@/lib/favorites/store'
import { jsonNoStore } from '@/lib/user-data'

export async function GET(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) {
    return error
  }
  return jsonNoStore(await store.read())
}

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
  const next = await store.update(change.data)
  if (!next) {
    return jsonNoStore({ error: 'favorites kept changing, try again' }, 409)
  }
  return jsonNoStore(next)
}
