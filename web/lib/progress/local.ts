import { useSyncExternalStore } from 'react'
import { createStore, useStore } from 'zustand'
import { persist } from 'zustand/middleware'
import { localSnapshot } from '../snapshot.ts'
import {
  fromV1,
  hasProgress,
  localProgressSchema,
  mergeProgress,
  NO_PROGRESS,
  progressData,
  progressV1Schema,
  progressV2Schema,
  sameFavoriteSpot,
  sameProgress,
  type FavoriteSpot,
  type LoopRange,
  type ProgressData,
} from './model.ts'

const SNAPSHOT_VERSION = 4

type Progress = ProgressData & {
  dirty: boolean
  /** Most recently edited first, so a closing page sends it first. */
  pendingLessons: string[]
  /** Local edits only. An upload can acknowledge this revision, never a later one. */
  revision: number
  /** The first sync with the server has finished, or failed. Not persisted. */
  remoteChecked: boolean
  jump: { lesson: string } | null
  displayedFavorite: string | null
  setLesson: (lesson: string) => void
  saveLesson: (lesson: string, ms: number) => void
  saveLoop: (lesson: string, range: LoopRange | null) => void
  saveFavorite: (spot: FavoriteSpot | null) => void
  jumpFavorites: (lesson: string) => void
}

// Two local actions can share a millisecond. Keep the second one newer
// even when seeking backwards or clearing the last favorite.
function nextTime(...entries: ({ at: number } | null | undefined)[]) {
  return Math.max(Date.now(), ...entries.map((entry) => (entry?.at ?? 0) + 1))
}

function pendingEdit(state: Progress, lesson: string) {
  return {
    pendingLessons: [
      lesson,
      ...state.pendingLessons.filter((id) => id !== lesson),
    ],
    dirty: true,
    revision: state.revision + 1,
  }
}

export const progressStore = createStore<Progress>()(
  persist(
    (set, get) => ({
      ...NO_PROGRESS,
      dirty: false,
      pendingLessons: [],
      revision: 0,
      remoteChecked: false,
      jump: null,
      displayedFavorite: null,
      setLesson: (id) => {
        const state = get()
        if (state.lesson?.id === id) return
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
          lessons: { ...state.lessons, [lesson]: { ms, at } },
          ...pendingEdit(state, lesson),
        })
      },
      saveLoop: (lesson, range) => {
        const state = get()
        const previous = state.loops[lesson]
        if (
          previous?.range?.firstMs === range?.firstMs &&
          previous?.range?.lastMs === range?.lastMs
        )
          return
        set({
          loops: {
            ...state.loops,
            [lesson]: { range, at: nextTime(previous) },
          },
          ...pendingEdit(state, lesson),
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
      version: SNAPSHOT_VERSION,
      storage: localSnapshot(SNAPSHOT_VERSION, localProgressSchema, {
        migrate(old, version) {
          // v3 already tracked pending lessons. Only the loops default is missing.
          if (version === 3) return localProgressSchema.parse(old)
          if (version < 2) {
            const data = fromV1(progressV1Schema.parse(old))
            return {
              ...data,
              dirty: hasProgress(data),
              pendingLessons: Object.keys(data.lessons),
            }
          }
          const data = progressV2Schema.parse(old)
          // Older snapshots only recorded a single dirty bit. Replay once.
          const pendingLessons = data.dirty
            ? Object.keys(data.lessons).sort(
                (a, b) => data.lessons[b].at - data.lessons[a].at,
              )
            : []
          return { ...data, pendingLessons }
        },
      }),
      partialize: (state) => ({
        ...progressData(state),
        dirty: state.dirty,
        pendingLessons: state.pendingLessons,
      }),
      // Defer hydration to match the server render.
      skipHydration: true,
    },
  ),
)

export function mergeRemoteProgress(
  remote: ProgressData,
  upload?: Pick<Progress, 'revision' | 'lessons' | 'loops'>,
): void {
  const state = progressStore.getState()
  const merged = mergeProgress(state, remote)
  // Acknowledge a lesson only if neither field changed during upload.
  const pendingLessons = upload
    ? state.pendingLessons.filter(
        (id) =>
          upload.lessons[id] !== state.lessons[id] ||
          upload.loops[id] !== state.loops[id],
      )
    : state.pendingLessons
  const dirty =
    pendingLessons.length > 0 ||
    (state.dirty && state.revision !== upload?.revision)
  if (
    sameProgress(merged, state) &&
    pendingLessons.length === state.pendingLessons.length &&
    dirty === state.dirty
  ) {
    return
  }
  progressStore.setState({ ...merged, dirty, pendingLessons })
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
