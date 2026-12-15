import {
  applyChange,
  FAVORITES_FILE,
  favoritesChangeSchema,
} from '@/lib/favorites/model'
import { conflict, jsonNoStore, readJson } from '@/lib/http'
import { openUserFile } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

export async function GET(request: Request) {
  const { store, error } = await openUserFile(request, FAVORITES_FILE)
  if (error) return error
  return jsonNoStore((await store.read()).value)
}

export async function POST(request: Request) {
  const { store, error } = await openUserFile(request, FAVORITES_FILE)
  if (error) return error
  const change = await readJson(request, favoritesChangeSchema)
  if (change.error) return change.error
  const next = await commitWithRetry(store, (favorites) =>
    applyChange(favorites, change.data, new Date().toISOString()),
  )
  if (!next) return conflict('favorites')
  return jsonNoStore(next)
}
