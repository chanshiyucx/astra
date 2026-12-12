import { callApi } from '@/lib/api-client'
import {
  favoriteLessonsSchema,
  favoritesSchema,
  type FavoriteLesson,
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
  const body = await callFavorites('', options)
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

export async function fetchFavoriteLessons(
  signal?: AbortSignal,
): Promise<FavoriteLesson[]> {
  const body = await callFavorites('/sentences', { signal })
  return favoriteLessonsSchema.parse(body)
}
