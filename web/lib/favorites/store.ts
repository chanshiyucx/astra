import 'server-only'
import {
  commitFavoriteChange,
  favoritesSchema,
  NO_FAVORITES,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites/model'
import type { OrResponse } from '@/lib/http'
import { openUserFile } from '@/lib/user-data'

export type FavoritesRepository = {
  read(): Promise<Favorites>
  /** Returns updated favorites, or null if concurrent writes exhausted retries. */
  update(change: FavoritesChange): Promise<Favorites | null>
}

export async function openFavorites(
  request: Request,
): Promise<OrResponse<{ store: FavoritesRepository }>> {
  const { store, error } = await openUserFile(request, {
    key: 'user/favorites.json',
    parse: (json) => favoritesSchema.parse(json),
    empty: NO_FAVORITES,
  })
  if (error) return { error }
  return {
    store: {
      read: async () => (await store.read()).value,
      update: (change) => commitFavoriteChange(store, change),
    },
  }
}
