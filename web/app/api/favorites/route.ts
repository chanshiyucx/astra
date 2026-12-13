import { favoritesChangeSchema } from '@/lib/favorites/model'
import { openFavorites } from '@/lib/favorites/store'
import { conflict, jsonNoStore, readJson } from '@/lib/http'

export async function GET(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) return error
  return jsonNoStore(await store.read())
}

export async function POST(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) return error
  const change = await readJson(request, favoritesChangeSchema)
  if (change.error) return change.error
  const next = await store.update(change.data)
  if (!next) return conflict('favorites')
  return jsonNoStore(next)
}
