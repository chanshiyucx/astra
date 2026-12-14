'use client'

import { useEffect, useRef, useState } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { getSession } from '@/lib/access'
import { HttpError, isNotConfigured, isUnauthorized } from '@/lib/api-client'
import { listen } from '@/lib/dom'
import {
  deleteExplanation,
  explainErrorMessage,
  fetchExplanations,
  requestExplanation,
} from '@/lib/explain/client'
import type {
  ExplanationEntry,
  ExplanationsResponse,
} from '@/lib/explain/model'
import { placeRecords } from '@/lib/sentence-records'

export type ExplainRequestState =
  | { status: 'loading' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; deleting: boolean }

export type ExplainPanelModel = {
  sentence: { id: number; text: string }
  entry: ExplanationEntry | undefined
  request: ExplainRequestState | undefined
  canExplain: boolean
  position: { index: number; total: number } | null
  step: (direction: -1 | 1) => void
  close: () => void
  explain: () => void
  regenerate: () => void
  remove: () => void
}

const requestKey = (lesson: string, id: number) => `${lesson}\n${id}`
const EMPTY_EXPLANATIONS: ReadonlyMap<number, ExplanationEntry> = new Map()
const EMPTY_REQUESTS: ReadonlyMap<string, ExplainRequestState> = new Map()
const EMPTY_LESSONS: Record<string, Map<number, ExplanationEntry>> = {}

type ExplanationCache = {
  sessionId: number | null
  enabled: boolean | null
  lessons: Map<string, Map<number, ExplanationEntry>>
}

const cache: ExplanationCache = {
  sessionId: null,
  enabled: null,
  lessons: new Map(),
}

function cacheForSession(): ExplanationCache {
  const id = getSession()?.id ?? null
  if (cache.sessionId !== id) {
    cache.sessionId = id
    cache.enabled = null
    cache.lessons.clear()
  }
  return cache
}

function readCached(lessonIds: string[]): ExplanationsResponse | null {
  const current = cacheForSession()
  if (current.enabled === null) return null
  const lessons: Record<string, Map<number, ExplanationEntry>> = {}
  let found = false
  for (const id of lessonIds) {
    const map = current.lessons.get(id)
    if (map) {
      lessons[id] = map
      found = true
    }
  }
  return found ? { enabled: current.enabled, lessons } : null
}

function mergeRead(
  lessons: string[],
  before: Map<string, Map<number, ExplanationEntry> | undefined>,
  next: ExplanationsResponse,
) {
  const current = cacheForSession()
  current.enabled = next.enabled
  const stale: string[] = []
  for (const [id, items] of Object.entries(next.lessons)) {
    if (current.lessons.get(id) !== before.get(id)) {
      stale.push(id)
    } else {
      current.lessons.set(id, items)
    }
  }
  return { data: readCached(lessons) ?? next, stale }
}

// Keeps previous explanations visible while a changed lesson list loads.
function useSavedExplanations(lessonIds: string[]) {
  const key = lessonIds.join('\n')
  const [loaded, setLoaded] = useState<ExplanationsResponse | null>(() =>
    readCached(lessonIds),
  )
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    const lessons = key.split('\n')
    let timer: number | undefined
    const session = getSession()
    // A transient failure can happen before or during reconciliation.
    let retried = false
    let reconciled = false
    const load = async (ids: string[]): Promise<void> => {
      if (signal.aborted || session !== getSession()) return
      try {
        // Each update replaces one lesson's Map. Its identity is our read version.
        const current = cacheForSession()
        const before = new Map(ids.map((id) => [id, current.lessons.get(id)]))
        const next = await fetchExplanations(ids, signal)
        if (signal.aborted) return
        if (session !== getSession()) return
        const { data, stale } = mergeRead(lessons, before, next)
        setLoaded(data)
        // Keep unaffected results. Reconcile only the raced lessons, once.
        if (reconciled) return
        if (!stale.length) return
        reconciled = true
        return load(stale)
      } catch (error) {
        if (
          signal.aborted ||
          session !== getSession() ||
          isUnauthorized(error) ||
          isNotConfigured(error)
        ) {
          return
        }
        const transient =
          error instanceof HttpError
            ? error.status >= 500
            : error instanceof TypeError
        if (retried || !transient) {
          console.error(error)
          return
        }
        // Retry once, waiting for connectivity if the browser is offline.
        retried = true
        const retryOnce = () => void load(ids)
        if (navigator.onLine) {
          timer = window.setTimeout(retryOnce, 2000)
        } else {
          listen(window, { online: retryOnce }, signal, { once: true })
        }
      }
    }
    void load(lessons)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [key])

  return [loaded, setLoaded] as const
}

export function useExplanations(lessonIds: string[]) {
  const { favorites, status, toggle } = useFavoritesContext()
  const [loaded, setLoaded] = useSavedExplanations(lessonIds)
  const [requests, setRequests] =
    useState<ReadonlyMap<string, ExplainRequestState>>(EMPTY_REQUESTS)
  const inFlightRef = useRef<Set<string> | null>(null)

  const update = (lesson: string, id: number, entry?: ExplanationEntry) => {
    const current = cacheForSession()
    const items = new Map(current.lessons.get(lesson))
    if (entry) items.set(id, entry)
    else items.delete(id)
    current.lessons.set(lesson, items)
    setLoaded((prev) =>
      prev ? { ...prev, lessons: { ...prev.lessons, [lesson]: items } } : prev,
    )
  }

  const setRequest = (
    lesson: string,
    id: number,
    state: ExplainRequestState | null,
  ) =>
    setRequests((prev) => {
      const next = new Map(prev)
      if (state) next.set(requestKey(lesson, id), state)
      else next.delete(requestKey(lesson, id))
      return next
    })
  const requestFor = (lesson: string, id: number) =>
    requests.get(requestKey(lesson, id))
  const clearError = (lesson: string, id: number) => {
    const key = requestKey(lesson, id)
    setRequests((prev) => {
      if (prev.get(key)?.status !== 'error') return prev
      const next = new Map(prev)
      next.delete(key)
      return next
    })
  }

  const failed = (
    lesson: string,
    id: number,
    error: unknown,
    deleting: boolean,
  ) => {
    if (isUnauthorized(error)) {
      setRequest(lesson, id, null)
      return
    }
    console.error(error)
    setRequest(lesson, id, {
      status: 'error',
      deleting,
      message: deleting
        ? 'Couldn’t delete this explanation. Try again.'
        : explainErrorMessage(error),
    })
  }

  // One request per sentence at a time; a second one while it runs is dropped.
  const exclusive = (
    lesson: string,
    id: number,
    run: () => Promise<void>,
  ): Promise<void> => {
    const k = requestKey(lesson, id)
    if (!inFlightRef.current) inFlightRef.current = new Set()
    const inFlight = inFlightRef.current
    if (inFlight.has(k)) return Promise.resolve()
    inFlight.add(k)
    return run().finally(() => {
      inFlight.delete(k)
    })
  }

  const explain = (
    lesson: string,
    sentences: { id: number; text: string }[],
    id: number,
    regenerate = false,
  ) =>
    exclusive(lesson, id, async () => {
      const session = getSession()
      // Snapshot before waiting so an unfavorite while loading isn't undone.
      const wasFavorited = placeRecords(
        favorites.lessons[lesson] ?? [],
        sentences,
      ).has(id)
      setRequest(lesson, id, { status: 'loading' })
      try {
        const { entry, created } = await requestExplanation(
          lesson,
          id,
          regenerate,
        )
        if (session !== getSession()) return
        update(lesson, id, entry)
        setRequest(lesson, id, null)
        if (!created) return
        if (!wasFavorited) void toggle(lesson, sentences, [id], 'add')
      } catch (error) {
        if (session !== getSession()) return
        failed(lesson, id, error, false)
      }
    })

  const remove = (lesson: string, id: number, entry: ExplanationEntry) =>
    exclusive(lesson, id, async () => {
      const session = getSession()
      setRequest(lesson, id, { status: 'deleting' })
      try {
        await deleteExplanation(lesson, entry)
        if (session !== getSession()) return
        update(lesson, id)
        setRequest(lesson, id, null)
      } catch (error) {
        if (session !== getSession()) return
        failed(lesson, id, error, true)
      }
    })

  return {
    canExplain: Boolean(loaded?.enabled && status === 'ready'),
    lessons: loaded?.lessons ?? EMPTY_LESSONS,
    explain,
    remove,
    clearError,
    requestFor,
  }
}

export function useLessonExplain<S extends { id: number; text: string }>(
  lessonId: string,
  sentences: S[],
) {
  const {
    lessons,
    canExplain,
    explain: requestExplain,
    remove,
    clearError,
    requestFor,
  } = useExplanations([lessonId])
  const explained = lessons[lessonId] ?? EMPTY_EXPLANATIONS
  const [openId, setOpenId] = useState<number | null>(null)

  const order: number[] = []
  for (const s of sentences) {
    if (explained.has(s.id)) order.push(s.id)
  }
  const index = openId === null ? -1 : order.indexOf(openId)

  const show = (id: number) => {
    clearError(lessonId, id)
    setOpenId(id)
  }

  const openSentence =
    openId === null ? undefined : sentences.find((s) => s.id === openId)
  const close = () => setOpenId(null)
  const explainSentence = (id: number) => {
    show(id)
    if (!explained.has(id)) void requestExplain(lessonId, sentences, id)
  }
  const step = (direction: -1 | 1) => {
    const n = order.length
    if (n === 0) return
    const from = index === -1 ? (direction === 1 ? -1 : 0) : index
    show(order[(from + direction + n) % n])
  }

  const panel: ExplainPanelModel | null = openSentence
    ? {
        sentence: openSentence,
        entry: explained.get(openSentence.id),
        request: requestFor(lessonId, openSentence.id),
        canExplain,
        position: index === -1 ? null : { index, total: order.length },
        step,
        close,
        explain: () => explainSentence(openSentence.id),
        regenerate: () => {
          if (explained.has(openSentence.id)) {
            void requestExplain(lessonId, sentences, openSentence.id, true)
          }
        },
        remove: () => {
          const entry = explained.get(openSentence.id)
          if (entry) void remove(lessonId, openSentence.id, entry)
        },
      }
    : null

  return {
    explained,
    panel,
    canOpen: (id: number) => canExplain || explained.has(id),
    close,
    explain: explainSentence,
  }
}
