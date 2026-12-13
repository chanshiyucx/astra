import { z } from 'zod'
import { callApi } from '@/lib/api-client'
import {
  favoriteLessonsSchema,
  favoritesSchema,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites/model'

const API = '/api/favorites'
const FETCH_TIMEOUT_MS = 10_000

export async function fetchFavorites({
  token,
  signal,
}: { token?: string; signal?: AbortSignal } = {}): Promise<Favorites> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const body = await callApi(API, {
    token,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  return favoritesSchema.parse(body)
}

export async function saveFavoriteChange(
  change: FavoritesChange,
): Promise<Favorites> {
  const body = await callApi(API, { method: 'POST', json: change })
  return favoritesSchema.parse(body)
}

const snapshotSchema = z.object({
  favorites: favoritesSchema,
  groups: favoriteLessonsSchema,
})

export async function fetchFavoriteLessons(signal?: AbortSignal) {
  const body = await callApi(`${API}/sentences?snapshot`, { signal })
  return snapshotSchema.parse(body)
}
