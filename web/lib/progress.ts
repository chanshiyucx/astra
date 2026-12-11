import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

/**
 * Where reading stopped, kept in this browser only (localStorage `astra.progress`): the lesson
 * in focus, a place in each lesson, and a place in the favorites list. Loops are not kept.
 */

/** A place in a lesson: the start of the sentence, in ms. Times survive re-alignment; ids may not. */
type LessonSpot = { ms: number; at: number }

/** A place in the favorites list: the sentence, found again by its text like a favorite is. */
export type FavoriteSpot = { lesson: string; sentence: number; text: string }

/**
 * A request to the favorites page to move to a lesson. "keep": stay put if already in it
 * (switching tabs). "first": go to its first sentence (picking it in the sidebar). `n` tells
 * one request from the next, so one made while the page was hidden is still seen.
 */
export type FavoritesJump = {
  lesson: string
  mode: 'keep' | 'first'
  n: number
}

/** Lessons remembered at most; the longest unvisited go first. */
const MAX_LESSONS = 100

type Progress = {
  /** The lesson in focus, shared by the sidebar's two tabs. */
  lesson: string | null
  lessons: Record<string, LessonSpot>
  favorites: FavoriteSpot | null
  jump: FavoritesJump | null
  setLesson: (lesson: string) => void
  saveLesson: (lesson: string, ms: number) => void
  saveFavorite: (spot: FavoriteSpot | null) => void
  jumpFavorites: (lesson: string, mode: FavoritesJump['mode']) => void
}

export const useProgress = create<Progress>()(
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
      saveFavorite: (favorites) => set({ favorites }),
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
      // Loaded after the first render (ProgressHydration), so it matches the server's HTML.
      skipHydration: true,
    },
  ),
)

/** Whether the saved progress has been read: restore nothing before. */
export function useProgressLoaded(): boolean {
  return useSyncExternalStore(
    (onChange) => useProgress.persist.onFinishHydration(onChange),
    () => useProgress.persist.hasHydrated(),
    () => false,
  )
}
