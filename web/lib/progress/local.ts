import { useSyncExternalStore } from 'react'
import { createStore, useStore } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  fromV1,
  hasProgress,
  mergeProgress,
  NO_PROGRESS,
  sameFavoriteSpot,
  trimLessons,
  type FavoriteSpot,
  type ProgressData,
  type ProgressV1,
} from './model.ts'

type Progress = ProgressData & {
  /** Changed here since the server last took it. */
  dirty: boolean
  /** Local edits only. An upload can acknowledge this revision, never a later one. */
  revision: number
  /** The first sync with the server has finished, or failed. Not persisted. */
  remoteChecked: boolean
  jump: { lesson: string } | null
  displayedFavorite: string | null
  setLesson: (lesson: string) => void
  saveLesson: (lesson: string, ms: number) => void
  saveFavorite: (spot: FavoriteSpot | null) => void
  jumpFavorites: (lesson: string) => void
}

// Two local actions can share a millisecond. Keep the second one newer
// even when seeking backwards or clearing the last favorite.
function nextTime(...entries: ({ at: number } | null | undefined)[]) {
  return Math.max(Date.now(), ...entries.map((entry) => (entry?.at ?? 0) + 1))
}

/**
 * This device's progress. The page reads and writes it here, so it works at once and
 * offline; `lib/progress/sync.ts` merges it with the server's in the background.
 */
export const progressStore = createStore<Progress>()(
  persist(
    (set, get) => ({
      ...NO_PROGRESS,
      dirty: false,
      revision: 0,
      remoteChecked: false,
      jump: null,
      displayedFavorite: null,
      setLesson: (id) => {
        const state = get()
        if (state.lesson?.id === id) {
          return
        }
        set({
          lesson: { id, at: nextTime(state.lesson) },
          dirty: true,
          revision: state.revision + 1,
        })
      },
      // Reading a lesson also makes it the one to resume, which matters once
      // another device may have opened a different lesson meanwhile.
      saveLesson: (lesson, ms) => {
        const state = get()
        if (state.lessons[lesson]?.ms === ms && state.lesson?.id === lesson) {
          return
        }
        const at = nextTime(state.lesson, state.lessons[lesson])
        set({
          lesson: { id: lesson, at },
          lessons: trimLessons({ ...state.lessons, [lesson]: { ms, at } }),
          dirty: true,
          revision: state.revision + 1,
        })
      },
      saveFavorite: (spot) => {
        const state = get()
        if (
          state.favorites !== null &&
          sameFavoriteSpot(state.favorites.spot, spot) &&
          (!spot || state.lesson?.id === spot.lesson)
        ) {
          return
        }
        const at = nextTime(state.lesson, state.favorites)
        set({
          favorites: { spot, at },
          ...(spot ? { lesson: { id: spot.lesson, at } } : {}),
          dirty: true,
          revision: state.revision + 1,
        })
      },
      jumpFavorites: (lesson) => set({ jump: { lesson } }),
    }),
    {
      name: 'astra.progress',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ lesson, lessons, favorites, dirty }) => ({
        lesson,
        lessons,
        favorites,
        dirty,
      }),
      // Progress from before syncing is uploaded once syncing starts.
      migrate: (old, version) => {
        if (version >= 2) {
          return old
        }
        const migrated = fromV1((old ?? {}) as ProgressV1)
        return { ...migrated, dirty: hasProgress(migrated) }
      },
      // Defer hydration to match the server render.
      skipHydration: true,
    },
  ),
)

/** Takes in progress from the server; what changed here later is kept. */
export function mergeRemoteProgress(
  remote: ProgressData,
  acknowledged?: number,
): void {
  const state = progressStore.getState()
  const merged = mergeProgress(state, remote)
  const dirty = state.dirty && state.revision !== acknowledged
  if (
    merged.lesson === state.lesson &&
    merged.lessons === state.lessons &&
    merged.favorites === state.favorites &&
    dirty === state.dirty
  ) {
    return
  }
  progressStore.setState({ ...merged, dirty })
}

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
