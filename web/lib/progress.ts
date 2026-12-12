import { useSyncExternalStore } from 'react'
import { createStore, useStore } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

/** Time offsets survive sentence ID changes. */
type LessonSpot = { ms: number; at: number }

export type FavoriteSpot = { lesson: string; sentence: number; text: string }

/** "keep" preserves the spot in the same lesson. `n` deduplicates jumps. */
export type FavoritesJump = {
  lesson: string
  mode: 'keep' | 'first'
  n: number
}

const MAX_LESSONS = 100

type Progress = {
  lesson: string | null
  lessons: Record<string, LessonSpot>
  favorites: FavoriteSpot | null
  jump: FavoritesJump | null
  setLesson: (lesson: string) => void
  saveLesson: (lesson: string, ms: number) => void
  saveFavorite: (
    spot: FavoriteSpot | null,
    options?: { preserveLessonFocus?: boolean },
  ) => void
  jumpFavorites: (lesson: string, mode: FavoritesJump['mode']) => void
}

export const progressStore = createStore<Progress>()(
  persist(
    (set) => ({
      lesson: null,
      lessons: {},
      favorites: null,
      jump: null,
      setLesson: (lesson) => set({ lesson }),
      saveLesson: (lesson, ms) =>
        set((state) => {
          if (state.lessons[lesson]?.ms === ms) {
            return state
          }
          const lessons = { ...state.lessons, [lesson]: { ms, at: Date.now() } }
          const ids = Object.keys(lessons)
          if (ids.length > MAX_LESSONS) {
            ids
              .sort((a, b) => lessons[a].at - lessons[b].at)
              .slice(0, ids.length - MAX_LESSONS)
              .forEach((id) => delete lessons[id])
          }
          return { lessons }
        }),
      saveFavorite: (favorites, { preserveLessonFocus } = {}) =>
        set(
          favorites && !preserveLessonFocus
            ? { favorites, lesson: favorites.lesson }
            : { favorites },
        ),
      jumpFavorites: (lesson, mode) =>
        set((state) => ({
          jump: { lesson, mode, n: (state.jump?.n ?? 0) + 1 },
        })),
    }),
    {
      name: 'astra.progress',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ lesson, lessons, favorites }) => ({
        lesson,
        lessons,
        favorites,
      }),
      // Defer hydration to match the server render.
      skipHydration: true,
    },
  ),
)

export function useProgress<T>(selector: (state: Progress) => T): T {
  return useStore(progressStore, selector)
}

export function useProgressLoaded(): boolean {
  return useSyncExternalStore(
    (onChange) => progressStore.persist.onFinishHydration(onChange),
    () => progressStore.persist.hasHydrated(),
    () => false,
  )
}
