import { createStore, useStore } from 'zustand'
import { persist } from 'zustand/middleware'
import { isHttpError, isNotConfigured, isUnauthorized } from '../api-client.ts'
import { ApiCode } from '../api-codes.ts'
import { fetchStats, uploadStats, type LessonSummary } from './client.ts'
import {
  advancePass,
  isEmpty,
  mergeData,
  mergeDays,
  NO_DATA,
  recordListening,
  recordPass,
  splitBatch,
  type DayStats,
  type Interval,
  type StatsData,
  type StatsDelta,
} from './model.ts'
import { readRejected, saveRejected, statsStorage } from './storage.ts'

export type StatsStatus = 'loading' | 'ready' | 'off' | 'error'

type Recorder = {
  status: StatsStatus
  server: StatsData | null
  /** Kept while a newer `server` makes sentence counts stale. */
  lessons: LessonSummary[] | null
  /** Monotonic `performance.now()` timestamp of last sync. */
  syncedAt: number | null
  summariesStale: boolean
  /** Explicitly rejected batches stay local, outside the retry queue. */
  rejected: unknown[]
  uploading: boolean
  /** Unconfirmed upload resent with the same id. */
  outbox: StatsDelta | null
  pending: StatsData
  /** Per-lesson heard ranges since the last completed pass on this device. */
  passes: Record<string, Interval[]>
}

export const statsStore = createStore<Recorder>()(
  persist(
    (): Recorder => ({
      status: 'loading',
      server: null,
      lessons: null,
      syncedAt: null,
      summariesStale: true,
      uploading: false,
      outbox: null,
      rejected: [],
      pending: NO_DATA,
      passes: {},
    }),
    {
      name: 'astra.stats',
      version: 1,
      storage: statsStorage,
      partialize: ({ outbox, pending, passes }) => ({
        outbox,
        pending,
        passes,
      }),
      skipHydration: true,
      // Merge during hydration: calling setState here would write the queue back.
      merge: (saved, current) => ({
        ...current,
        ...(saved ?? {}),
        rejected: readRejected(),
      }),
    },
  ),
)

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

// One serial uploader per page. A restored outbox keeps its original id.
let stream: string | undefined
let sequence = 0
let inFlight: Promise<void> | null = null
let session = 0
let readVersion = 0

export function stopStats() {
  session++
  readVersion++
  inFlight = null
  statsStore.setState({
    status: 'loading',
    server: null,
    lessons: null,
    syncedAt: null,
    summariesStale: true,
    uploading: false,
  })
}

function takeOutbox(): StatsDelta | null {
  const { outbox, pending } = statsStore.getState()
  if (!outbox && isEmpty(pending)) return null
  const [batch, rest] = splitBatch(outbox ?? pending)
  if (outbox && isEmpty(rest)) return outbox
  stream ??= crypto.randomUUID()
  const next = { id: outbox?.id ?? `${stream}:${++sequence}`, ...batch }
  statsStore.setState({
    outbox: next,
    pending: outbox ? mergeData(rest, pending) : rest,
  })
  return next
}

export async function flushStats(keepalive = false): Promise<void> {
  openStretches.forEach((commit) => commit())
  if (inFlight) return inFlight
  if (statsStore.getState().status !== 'ready') return
  const delta = takeOutbox()
  if (delta) await send(delta, keepalive)
}

function send(delta: StatsDelta, keepalive: boolean) {
  const current = session
  readVersion++
  statsStore.setState({ uploading: true })
  inFlight = uploadStats(delta, keepalive)
    .then(({ stats }) => {
      if (current !== session) return
      // Keep the old sentence counts on screen until a full read replaces them.
      statsStore.setState({
        status: 'ready',
        server: stats,
        syncedAt: performance.now(),
        summariesStale: true,
        outbox: null,
      })
    })
    .catch((error: unknown) => {
      if (current !== session) return
      if (isHttpError(error, 400, ApiCode.InvalidStatsDelta)) {
        const { outbox, rejected } = statsStore.getState()
        if (outbox?.id === delta.id) {
          console.error('Stats batch rejected', delta.id, error.code)
          // Commit the live queue before writing optional diagnostics.
          statsStore.setState({ outbox: null })
          statsStore.setState({ rejected: saveRejected([...rejected, outbox]) })
        }
        return
      }
      failed(error)
    })
    .finally(() => {
      if (current !== session) return
      inFlight = null
      statsStore.setState({ uploading: false })
    })
  return inFlight
}

function failed(error: unknown): void {
  if (isUnauthorized(error)) return
  if (isNotConfigured(error)) {
    statsStore.setState({ status: 'off' })
  } else {
    console.error(error)
    if (!statsStore.getState().server) statsStore.setState({ status: 'error' })
  }
}

/** Resolve uncertain writes before reading. Otherwise the server snapshot may
 * already include the outbox and the UI would add the same listening twice. */
export async function loadStats(
  signal: AbortSignal,
  summaries = false,
): Promise<void> {
  if (signal.aborted) return
  if (inFlight) return inFlight
  const delta = takeOutbox()
  if (delta) {
    const current = session
    await send(delta, false)
    // An explicitly rejected first upload leaves no server snapshot.
    // Read it now so the page can finish loading and later batches can sync.
    const { server, outbox } = statsStore.getState()
    if (signal.aborted || current !== session || server || outbox) return
  }
  const version = ++readVersion
  try {
    const { stats, lessons } = await fetchStats(signal, summaries)
    if (signal.aborted || version !== readVersion) return
    statsStore.setState({
      status: 'ready',
      server: stats,
      syncedAt: performance.now(),
      summariesStale: !summaries,
      ...(summaries ? { lessons } : {}),
    })
  } catch (error) {
    if (!signal.aborted && version === readVersion) failed(error)
    return
  }
  await flushStats()
}

/** Older numbers than this are fetched again when the stats page opens. */
const FRESH_MS = 30_000

export async function refreshStats(signal: AbortSignal): Promise<void> {
  await flushStats()
  const { outbox, summariesStale, syncedAt, status } = statsStore.getState()
  if (
    status === 'ready' &&
    !outbox &&
    (summariesStale ||
      syncedAt === null ||
      performance.now() - syncedAt > FRESH_MS)
  ) {
    await loadStats(signal, true)
  }
}

export function useStats<T>(selector: (state: Recorder) => T): T {
  return useStore(statsStore, selector)
}

export function useStatsData(): StatsData {
  const server = useStats((s) => s.server)
  const outbox = useStats((s) => s.outbox)
  const pending = useStats((s) => s.pending)
  return [outbox, pending].reduce<StatsData>(
    (data, extra) => (extra && !isEmpty(extra) ? mergeData(data, extra) : data),
    server ?? NO_DATA,
  )
}

/** Merges only day totals, skipping per-lesson interval merges for day-only views. */
export function useStatsDays(): Record<string, DayStats> {
  const server = useStats((s) => s.server?.days ?? NO_DATA.days)
  const outbox = useStats((s) => s.outbox?.days ?? null)
  const pending = useStats((s) => s.pending.days)
  let days = server
  if (outbox) days = mergeDays(days, outbox)
  return mergeDays(days, pending)
}

export function usePendingStats(): boolean {
  return useStats((s) => s.outbox !== null || !isEmpty(s.pending))
}
