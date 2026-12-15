import { mergeRemoteProgress, progressStore } from './local.ts'
import { MAX_PROGRESS_UPLOAD, type ProgressData } from './model.ts'

const PUSH_DELAY_MS = 15_000
const MAX_RETRY_MS = 120_000

// Leave room for the stats upload sharing the browser's keepalive budget.
const KEEPALIVE_BYTES = 32 * 1024

function pickLessons<T>(entries: Record<string, T>, ids: string[]) {
  return Object.fromEntries(
    ids
      .filter((id) => Object.hasOwn(entries, id))
      .map((id) => [id, entries[id]]),
  )
}

function uploadBatch(
  state: ReturnType<typeof progressStore.getState>,
  keepalive: boolean,
) {
  const { lesson, favorites, pendingLessons, lessons, loops } = state
  let size = Math.min(MAX_PROGRESS_UPLOAD, pendingLessons.length)
  for (;;) {
    const ids = pendingLessons.slice(0, size)
    const batch = {
      lesson,
      favorites,
      lessons: pickLessons(lessons, ids),
      loops: pickLessons(loops, ids),
    }
    if (!keepalive || new Blob([JSON.stringify(batch)]).size <= KEEPALIVE_BYTES)
      return batch
    if (size <= 1) return null
    size = Math.floor(size / 2)
  }
}

type ProgressApi = {
  fetchProgress: (signal: AbortSignal) => Promise<ProgressData>
  uploadProgress: (
    data: ProgressData,
    keepalive: boolean,
  ) => Promise<ProgressData>
  shouldStop: (error: unknown) => boolean
}

/** One session per unlocked page. Both GET and POST return the merged progress. */
export function createProgressSync(api: ProgressApi) {
  let stopped = false
  let active: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let retryDelay = PUSH_DELAY_MS
  let uploading = false
  let refreshQueued = false

  function cancelTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function schedule(delay = PUSH_DELAY_MS) {
    if (stopped || timer !== null) return
    timer = setTimeout(() => {
      timer = null
      void refresh()
    }, delay)
  }

  const unsubscribe = progressStore.subscribe((state, prev) => {
    if (state.revision === prev.revision) return
    // Flush range edits after the current gesture, including any associated seek.
    if (state.loops !== prev.loops && retryDelay === PUSH_DELAY_MS) {
      cancelTimer()
      schedule(0)
    } else {
      schedule()
    }
  })

  function stop() {
    stopped = true
    cancelTimer()
    active?.abort()
    unsubscribe()
  }

  async function refresh(keepalive = false) {
    const state = progressStore.getState()
    if (stopped || (keepalive && !state.dirty)) return
    // A closing page cannot wait for an ordinary request. The server merges
    // duplicate or out-of-order uploads, so send the latest snapshot now.
    if (uploading && !keepalive) {
      refreshQueued = true
      return
    }
    refreshQueued = false
    cancelTimer()
    active?.abort()
    // Cancel a superseded GET and ignore stale POST replies. Already sent
    // POSTs may still complete on the server.
    active = new AbortController()
    const { signal } = active
    uploading = state.dirty
    let succeeded = false
    try {
      if (state.dirty) {
        let snapshot = state
        do {
          const batch = uploadBatch(snapshot, keepalive)
          if (!batch) return
          const remote = await api.uploadProgress(batch, keepalive)
          if (signal.aborted) return
          mergeRemoteProgress(remote, {
            revision: snapshot.revision,
            lessons: batch.lessons,
            loops: batch.loops,
          })
          snapshot = progressStore.getState()
          // Later edits have their own timer. A hidden page only sends one batch.
        } while (
          !keepalive &&
          snapshot.revision === state.revision &&
          snapshot.pendingLessons.length
        )
      } else {
        const remote = await api.fetchProgress(signal)
        if (signal.aborted) return
        mergeRemoteProgress(remote)
      }
      retryDelay = PUSH_DELAY_MS
      succeeded = true
    } catch (error) {
      if (signal.aborted) return
      if (api.shouldStop(error)) {
        stop()
        return
      }
      console.error(error)
      cancelTimer()
      schedule(retryDelay)
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS)
    } finally {
      if (!signal.aborted) {
        active = null
        uploading = false
        // A later edit's timer may have expired during a slow upload.
        if (succeeded && refreshQueued && progressStore.getState().dirty) {
          void refresh()
        }
      }
    }
  }

  return { refresh, stop }
}
