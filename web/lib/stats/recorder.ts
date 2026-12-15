import { createStore, useStore } from 'zustand'
import { isHttpError, isNotConfigured, isUnauthorized } from '../api-client.ts'
import { ApiCode } from '../api-codes.ts'
import { fetchStats, uploadStats } from './client.ts'
import {
  isEmpty,
  mergeData,
  mergeDays,
  NO_DATA,
  recordListening,
  splitBatch,
  type DayStats,
  type StatsData,
  type StatsDelta,
} from './model.ts'
import {
  holdQueue,
  readRejected,
  saveQueue,
  saveRejected,
  takeClosedQueues,
  type Queue,
} from './storage.ts'

export type StatsStatus = 'loading' | 'ready' | 'off' | 'error'

type Recorder = {
  status: StatsStatus
  server: StatsData | null
  /** Monotonic `performance.now()` timestamp of last sync. */
  syncedAt: number | null
  /** Explicitly rejected batches stay local, outside the retry queue. */
  rejected: unknown[]
  uploading: boolean
  /** Unconfirmed upload resent with the same id. */
  outbox: StatsDelta | null
  /** Unconfirmed uploads of closed tabs, sent before this tab's own. */
  inherited: StatsDelta[]
  pending: StatsData
}

export const statsStore = createStore<Recorder>()(() => ({
  status: 'loading',
  server: null,
  syncedAt: null,
  uploading: false,
  outbox: null,
  inherited: [],
  rejected: [],
  pending: NO_DATA,
}))

// Identifies this page in its queue's storage key and in its upload ids.
let tabId: string | undefined
const ownTab = () => (tabId ??= crypto.randomUUID())

function saveOwnQueue() {
  const { outbox, inherited, pending } = statsStore.getState()
  saveQueue(ownTab(), { outbox, inherited, pending })
}

let holding: Promise<boolean> | null = null
let restoring: Promise<void> = Promise.resolve()

/**
 * Starts saving this tab's queue and takes over those of closed tabs. Each tab
 * has its own, so open tabs never upload or overwrite each other's listening.
 * Call before the first read: see `loadStats`.
 */
export function restoreStats(): Promise<void> {
  restoring = restoring.then(restore).catch(console.error)
  return restoring
}

async function restore(): Promise<void> {
  statsStore.setState({ rejected: readRejected() })
  holding ??= startSaving()
  if (await holding) await takeClosedQueues(adoptQueue)
}

async function startSaving(): Promise<boolean> {
  // Saving without the lock would let another tab take the queue from under us.
  if (!globalThis.navigator?.locks || !(await holdQueue(ownTab()))) return false
  saveOwnQueue()
  statsStore.subscribe((state, previous) => {
    if (
      state.outbox !== previous.outbox ||
      state.inherited !== previous.inherited ||
      state.pending !== previous.pending
    ) {
      saveOwnQueue()
    }
  })
  return true
}

function adoptQueue({ outbox, inherited, pending }: Queue): void {
  const state = statsStore.getState()
  // Unconfirmed batches keep their ids: the server may already have them.
  const batches = outbox ? [outbox, ...inherited] : inherited
  statsStore.setState({
    inherited: [...state.inherited, ...batches],
    pending: mergeData(state.pending, pending),
  })
}

/** Adds `ms` of audio that just played. */
export function recordStretch(lesson: string, ms: number): void {
  const { status, pending } = statsStore.getState()
  if (status === 'off') return
  statsStore.setState({
    pending: recordListening(pending, lesson, ms, new Date()),
  })
}

/** Players register their unfinished stretch so an upload includes it. */
const openStretches = new Set<() => void>()

export function trackOpenStretch(commit: () => void): () => void {
  openStretches.add(commit)
  return () => openStretches.delete(commit)
}

// One serial uploader per page. An inherited batch keeps its original id.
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
    syncedAt: null,
    uploading: false,
  })
}

function takeOutbox(): StatsDelta | null {
  const { inherited, pending, ...state } = statsStore.getState()
  const outbox = state.outbox ?? inherited[0]
  if (!outbox && isEmpty(pending)) return null
  const nextInherited = !state.outbox && outbox ? inherited.slice(1) : inherited
  const [batch, rest] = splitBatch(outbox ?? pending)
  if (outbox && isEmpty(rest)) {
    if (!state.outbox) statsStore.setState({ outbox, inherited: nextInherited })
    return outbox
  }
  const next = { id: outbox?.id ?? `${ownTab()}:${++sequence}`, ...batch }
  statsStore.setState({
    outbox: next,
    inherited: nextInherited,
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
      // Until the last inherited batch is confirmed, a snapshot may or may not
      // include the rest, so it cannot be shown next to them.
      if (statsStore.getState().inherited.length > 0) {
        statsStore.setState({ outbox: null })
        return
      }
      statsStore.setState({
        status: 'ready',
        server: stats,
        syncedAt: performance.now(),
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
export async function loadStats(signal: AbortSignal): Promise<void> {
  // An online event can arrive while we're still discovering unconfirmed uploads.
  await restoring
  if (signal.aborted) return
  if (inFlight) return inFlight
  const current = session
  for (let delta = takeOutbox(); delta; delta = takeOutbox()) {
    await send(delta, false)
    // A rejected batch, or one with inherited batches behind it, leaves no
    // server snapshot: go on until one does or there is nothing left to send.
    const { server, outbox } = statsStore.getState()
    if (signal.aborted || current !== session || server || outbox) return
  }
  const version = ++readVersion
  try {
    const { stats } = await fetchStats(signal)
    if (signal.aborted || version !== readVersion) return
    statsStore.setState({
      status: 'ready',
      server: stats,
      syncedAt: performance.now(),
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
  const { outbox, syncedAt, status } = statsStore.getState()
  if (
    status === 'ready' &&
    !outbox &&
    (syncedAt === null || performance.now() - syncedAt > FRESH_MS)
  ) {
    await loadStats(signal)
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

/** Merges only day totals, for views that show no lessons. */
export function useStatsDays(): Record<string, DayStats> {
  const server = useStats((s) => s.server?.days ?? NO_DATA.days)
  const outbox = useStats((s) => s.outbox?.days ?? null)
  const pending = useStats((s) => s.pending.days)
  let days = server
  if (outbox) days = mergeDays(days, outbox)
  return mergeDays(days, pending)
}

export function usePendingStats(): boolean {
  return useStats(
    (s) => s.outbox !== null || s.inherited.length > 0 || !isEmpty(s.pending),
  )
}
