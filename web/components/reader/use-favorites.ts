'use client'

import { useCallback, useMemo } from 'react'
import { useFavoritesContext } from '@/components/favorites-provider'
import type { Sentence } from '@/lib/content'
import { placeFavorites, toggleChange } from '@/lib/favorites'

/** One lesson's favorite sentences, from the site-wide list (FavoritesProvider). */
export function useFavorites(lessonId: string, sentences: Sentence[]) {
  const { favorites, status, change } = useFavoritesContext()

  // Sentence id → the favorite marking it.
  const placed = useMemo(
    () => placeFavorites(favorites.lessons[lessonId] ?? [], sentences),
    [favorites, lessonId, sentences],
  )
  const ids = useMemo(() => new Set(placed.keys()), [placed])

  /** Favorite these sentences, or, if all of them already are, remove them. */
  const toggle = useCallback(
    (sentenceIds: number[]) =>
      change(lessonId, (stored) =>
        toggleChange(lessonId, stored, sentences, sentenceIds),
      ),
    [change, lessonId, sentences],
  )

  return { ids, toggle, enabled: status === 'ready' || status === 'locked' }
}
