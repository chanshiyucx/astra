import { z } from 'zod'
import { callApi } from '@/lib/api-client'
import {
  favoriteLessonsSchema,
  favoritesSchema,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites/model'

const API = '/api/favorites'

function callFavorites(
  path = '',
  init?: RequestInit & { token?: string },
): Promise<unknown> {
  return callApi(`${API}${path}`, init)
}

export async function fetchFavorites(options?: {
  token?: string
  signal?: AbortSignal
}): Promise<Favorites> {
  const timeout = AbortSignal.timeout(10_000)
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout
  const body = await callFavorites('', { ...options, signal })
  return favoritesSchema.parse(body)
}

export async function saveFavoriteChange(
  change: FavoritesChange,
): Promise<Favorites> {
  const body = await callFavorites('', {
    method: 'POST',
    body: JSON.stringify(change),
  })
  return favoritesSchema.parse(body)
}

const snapshotSchema = z.object({
  favorites: favoritesSchema,
  groups: favoriteLessonsSchema,
})

export async function fetchFavoriteLessons(signal?: AbortSignal) {
  const body = await callFavorites('/sentences?snapshot', { signal })
  return snapshotSchema.parse(body)
}
