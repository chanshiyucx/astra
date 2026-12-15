import { createStore } from 'zustand'
import { getSession, subscribeSession } from '../access.ts'
import type { ExplanationEntry, ExplanationsResponse } from './model.ts'

export type ExplainRequestState =
  | { status: 'loading' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; deleting: boolean }

export const EMPTY_EXPLANATIONS: ReadonlyMap<number, ExplanationEntry> =
  new Map()
const EMPTY_REQUESTS: ReadonlyMap<string, ExplainRequestState> = new Map()

type ExplainCacheState = {
  sessionId: number | null
  enabled: boolean | null
  lessons: Record<string, ReadonlyMap<number, ExplanationEntry>>
  requests: ReadonlyMap<string, ExplainRequestState>
}

const emptyState = (sessionId: number | null): ExplainCacheState => ({
  sessionId,
  enabled: null,
  lessons: {},
  requests: EMPTY_REQUESTS,
})

export const explainStore = createStore<ExplainCacheState>(() =>
  emptyState(null),
)

let inFlight = new Set<string>()
let watchingSession = false

export const explainRequestKey = (lesson: string, id: number) =>
  `${lesson}\n${id}`

export function syncExplainSession(): number | null {
  if (!watchingSession && typeof window !== 'undefined') {
    watchingSession = true
    subscribeSession(() => {
      syncExplainSession()
    })
  }
  const id = getSession()?.id ?? null
  if (explainStore.getState().sessionId !== id) {
    // Old requests keep their own set until their finally handlers run.
    inFlight = new Set()
    explainStore.setState(emptyState(id))
  }
  return id
}

/** Snapshot each requested lesson's Map reference as a read version before fetching. */
export function snapshotLessonVersions(
  ids: string[],
): Map<string, ReadonlyMap<number, ExplanationEntry> | undefined> {
  syncExplainSession()
  const { lessons } = explainStore.getState()
  return new Map(ids.map((id) => [id, lessons[id]]))
}

/**
 * Merges a fetch response into the shared store without overwriting lessons
 * mutated while the fetch was in flight. Returns raced lesson IDs to retry once.
 */
export function mergeExplainRead(
  before: Map<string, ReadonlyMap<number, ExplanationEntry> | undefined>,
  next: ExplanationsResponse,
): string[] {
  syncExplainSession()
  const state = explainStore.getState()
  const lessons = { ...state.lessons }
  const stale: string[] = []
  let changed = state.enabled !== next.enabled
  for (const [id, items] of Object.entries(next.lessons)) {
    if (state.lessons[id] !== before.get(id)) {
      stale.push(id)
    } else {
      lessons[id] = items
      changed = true
    }
  }
  if (changed) {
    explainStore.setState({ enabled: next.enabled, lessons })
  }
  return stale
}

export function setExplanationEntry(
  lesson: string,
  id: number,
  entry?: ExplanationEntry,
) {
  syncExplainSession()
  const state = explainStore.getState()
  const items = new Map(state.lessons[lesson])
  if (entry) items.set(id, entry)
  else items.delete(id)
  explainStore.setState({
    lessons: { ...state.lessons, [lesson]: items },
  })
}

export function setExplainRequest(
  lesson: string,
  id: number,
  nextState: ExplainRequestState | null,
) {
  syncExplainSession()
  const key = explainRequestKey(lesson, id)
  const prev = explainStore.getState().requests
  if (nextState === null && !prev.has(key)) return
  const next = new Map(prev)
  if (nextState) next.set(key, nextState)
  else next.delete(key)
  explainStore.setState({ requests: next })
}

export function clearExplainError(lesson: string, id: number) {
  syncExplainSession()
  const key = explainRequestKey(lesson, id)
  if (explainStore.getState().requests.get(key)?.status !== 'error') return
  setExplainRequest(lesson, id, null)
}

export function runExclusiveExplain(
  lesson: string,
  id: number,
  run: () => Promise<void>,
): Promise<void> {
  syncExplainSession()
  const key = explainRequestKey(lesson, id)
  const pending = inFlight
  if (pending.has(key)) return Promise.resolve()
  pending.add(key)
  return run().finally(() => {
    pending.delete(key)
  })
}
