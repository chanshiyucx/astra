import { mergeRemoteProgress, progressStore } from './local.ts'
import { progressData, type ProgressData } from './model.ts'

const PUSH_DELAY_MS = 15_000
const MAX_RETRY_MS = 120_000

type ProgressApi = {
  fetchProgress: (signal: AbortSignal) => Promise<ProgressData>
  uploadProgress: (
    data: ProgressData,
    keepalive: boolean,
  ) => Promise<ProgressData>
  isUnauthorized: (error: unknown) => boolean
}

/** One session per unlocked page. Both GET and POST return the merged progress. */
export function createProgressSync(api: ProgressApi) {
  let stopped = false
  let active: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let retryDelay = PUSH_DELAY_MS
  let uploading = false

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
    if (state.revision !== prev.revision) schedule()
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
    if (uploading && !keepalive) return
    cancelTimer()
    active?.abort()
    // Cancel a superseded GET and ignore stale POST replies. Already sent
    // POSTs may still complete on the server.
    active = new AbortController()
    const { signal } = active
    uploading = state.dirty
    let succeeded = false
    try {
      const remote = state.dirty
        ? await api.uploadProgress(progressData(state), keepalive)
        : await api.fetchProgress(signal)
      if (signal.aborted) return
      retryDelay = PUSH_DELAY_MS
      mergeRemoteProgress(remote, state.dirty ? state.revision : undefined)
      succeeded = true
    } catch (error) {
      if (signal.aborted) return
      if (api.isUnauthorized(error)) {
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
        if (succeeded && timer === null && progressStore.getState().dirty) {
          void refresh()
        }
      }
    }
  }

  return { refresh, stop }
}
