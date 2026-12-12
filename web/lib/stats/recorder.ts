import { createStore, useStore } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { HttpError, isUnauthorized, isUnavailable } from '@/lib/api-client'
import { fetchStats, uploadStats, type LessonSummary } from '@/lib/stats/client'
import {
  advancePass,
  isEmpty,
  mergeData,
  NO_DATA,
  recordListening,
  recordPass,
  type Interval,
  type StatsData,
  type StatsDelta,
} from '@/lib/stats/model'

export type StatsStatus = 'loading' | 'ready' | 'locked' | 'off' | 'error'

type Recorder = {
  status: StatsStatus
  /** The stats as the server last returned them. */
  server: StatsData | null
  lessons: LessonSummary[]
  /** When `server` was last brought up to date (performance.now()). */
  syncedAt: number | null
  uploading: boolean
  /** An upload sent but not yet confirmed; resent with the same id. */
  outbox: StatsDelta | null
  /** Listening not uploaded yet. */
  pending: StatsData
  /** This device's way through each lesson since its last full pass. */
  passes: Record<string, Interval[]>
}

export const statsStore = createStore<Recorder>()(
  persist(
    (): Recorder => ({
      status: 'loading',
      server: null,
      lessons: [],
      syncedAt: null,
      uploading: false,
      outbox: null,
      pending: NO_DATA,
      passes: {},
    }),
    {
      name: 'astra.stats',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ outbox, pending, passes }) => ({
        outbox,
        pending,
        passes,
      }),
      skipHydration: true,
    },
  ),
)

/** Adds a stretch of audio that was played through. */
export function recordStretch(
  lesson: string,
  stretch: Interval,
  duration: number,
): void {
  const state = statsStore.getState()
  if (state.status === 'off' || !(stretch[1] > stretch[0])) {
    return
  }
  let pending = recordListening(state.pending, lesson, stretch, new Date())
  const pass = advancePass(state.passes[lesson] ?? [], stretch, duration)
  if (pass.done) {
    pending = recordPass(pending, lesson)
  }
  statsStore.setState({
    pending,
    passes: { ...state.passes, [lesson]: pass.current },
  })
}

/** Players register their unfinished stretch so an upload includes it. */
const openStretches = new Set<() => void>()

export function trackOpenStretch(commit: () => void): () => void {
  openStretches.add(commit)
  return () => openStretches.delete(commit)
}

let inFlight: Promise<void> | null = null

/** Uploads the listening the server does not have yet; while an upload runs, waits for it. */
export async function flushStats(keepalive = false): Promise<void> {
  openStretches.forEach((commit) => commit())
  if (!inFlight) {
    const delta = takeOutbox()
    if (!delta) {
      return
    }
    statsStore.setState({ uploading: true })
    inFlight = send(delta, keepalive).finally(() => {
      inFlight = null
      statsStore.setState({ uploading: false })
    })
  }
  await inFlight
}

/** The upload to send: the unconfirmed one again, or everything pending under a new id. */
function takeOutbox(): StatsDelta | null {
  const { status, outbox, pending } = statsStore.getState()
  if (status !== 'ready') {
    return null
  }
  if (outbox || isEmpty(pending)) {
    return outbox
  }
  const next = { id: crypto.randomUUID(), ...pending }
  statsStore.setState({ outbox: next, pending: NO_DATA })
  return next
}

async function send(delta: StatsDelta, keepalive: boolean): Promise<void> {
  try {
    const { stats, lessons } = await uploadStats(delta, keepalive)
    statsStore.setState({
      server: stats,
      lessons,
      syncedAt: performance.now(),
      outbox: null,
    })
  } catch (error) {
    if (error instanceof HttpError && error.status === 400) {
      // The server will never take it; do not resend it forever.
      console.error(error)
      statsStore.setState({ outbox: null })
    } else {
      failed(error)
    }
  }
}

/** Sets the status a failed request implies; other errors keep the last good state. */
function failed(error: unknown): void {
  if (isUnauthorized(error)) {
    statsStore.setState({ status: 'locked' })
  } else if (isUnavailable(error)) {
    statsStore.setState({ status: 'off' })
  } else {
    console.error(error)
  }
}

export async function loadStats(signal: AbortSignal): Promise<void> {
  try {
    const { stats, lessons } = await fetchStats(signal)
    // An upload that ran meanwhile returns its own, newer copy.
    if (!inFlight) {
      statsStore.setState({
        server: stats,
        lessons,
        syncedAt: performance.now(),
      })
    }
    statsStore.setState({ status: 'ready' })
  } catch (error) {
    if (signal.aborted) {
      return
    }
    failed(error)
    if (statsStore.getState().status === 'loading') {
      statsStore.setState({ status: 'error' })
    }
    return
  }
  await flushStats()
}

/** Older numbers than this are fetched again when the stats page opens. */
const FRESH_MS = 30_000

/** Brings the stats page up to date: uploads what is pending, or refetches if that left them stale. */
export async function refreshStats(signal: AbortSignal): Promise<void> {
  await flushStats()
  const { syncedAt } = statsStore.getState()
  if (syncedAt === null || performance.now() - syncedAt > FRESH_MS) {
    await loadStats(signal)
  }
}

export function useStats<T>(selector: (state: Recorder) => T): T {
  return useStore(statsStore, selector)
}

/** Server stats with this device's unsent listening added, so numbers move while playing. */
export function useStatsData(): StatsData {
  const server = useStats((s) => s.server)
  const outbox = useStats((s) => s.outbox)
  const pending = useStats((s) => s.pending)
  return [outbox, pending].reduce<StatsData>(
    (data, extra) => (extra ? mergeData(data, extra) : data),
    server ?? NO_DATA,
  )
}

/** Whether everything recorded on this device has reached the server. */
export function useSynced(): boolean {
  return useStats((s) => s.outbox === null && isEmpty(s.pending))
}
