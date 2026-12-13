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

// Keeps previous explanations visible while a changed lesson list loads.
export function useExplanations(lessonIds: string[]) {
  const { favorites, status, toggle } = useFavoritesContext()
  const key = lessonIds.join('\n')
  const [loaded, setLoaded] = useState<ExplanationsResponse | null>(null)
  const [requests, setRequests] = useState<
    ReadonlyMap<string, ExplainRequestState>
  >(new Map())
  const inFlightRef = useRef(new Set<string>())

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    const lessons = key.split('\n')
    let timer: number | undefined
    const load = async (retry: boolean) => {
      try {
        const next = await fetchExplanations(lessons, signal)
        if (!signal.aborted) setLoaded(next)
      } catch (error) {
        if (signal.aborted || isUnauthorized(error) || isNotConfigured(error)) {
          return
        }
        const transient =
          error instanceof HttpError
            ? error.status >= 500
            : error instanceof TypeError
        if (!retry || !transient) {
          console.error(error)
          return
        }
        // Retry once, waiting for connectivity if the browser is offline.
        const retryOnce = () => void load(false)
        if (navigator.onLine) {
          timer = window.setTimeout(retryOnce, 2000)
        } else {
          listen(window, { online: retryOnce }, signal, { once: true })
        }
      }
    }
    void load(true)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [key])

  const update = (lesson: string, id: number, entry?: ExplanationEntry) =>
    setLoaded((prev) => {
      if (!prev) return prev
      const items = new Map(prev.lessons[lesson])
      if (entry) items.set(id, entry)
      else items.delete(id)
      return { ...prev, lessons: { ...prev.lessons, [lesson]: items } }
    })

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
    if (requestFor(lesson, id)?.status === 'error') setRequest(lesson, id, null)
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
    if (inFlightRef.current.has(k)) return Promise.resolve()
    inFlightRef.current.add(k)
    return run().finally(() => {
      inFlightRef.current.delete(k)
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
        update(lesson, id, entry)
        setRequest(lesson, id, null)
        if (!created || session !== getSession() || wasFavorited) return
        void toggle(lesson, sentences, [id], 'add')
      } catch (error) {
        failed(lesson, id, error, false)
      }
    })

  const remove = (lesson: string, id: number, entry: ExplanationEntry) =>
    exclusive(lesson, id, async () => {
      setRequest(lesson, id, { status: 'deleting' })
      try {
        await deleteExplanation(lesson, entry)
        update(lesson, id)
        setRequest(lesson, id, null)
      } catch (error) {
        failed(lesson, id, error, true)
      }
    })

  return {
    canExplain: Boolean(loaded?.enabled && status === 'ready'),
    lessons: loaded?.lessons ?? {},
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
  const all = useExplanations([lessonId])
  const explained = all.lessons[lessonId] ?? EMPTY_EXPLANATIONS
  const [openId, setOpenId] = useState<number | null>(null)

  const order = sentences.filter((s) => explained.has(s.id)).map((s) => s.id)
  const index = openId === null ? -1 : order.indexOf(openId)

  const show = (id: number) => {
    all.clearError(lessonId, id)
    setOpenId(id)
  }

  const openSentence =
    openId === null ? undefined : sentences.find((s) => s.id === openId)
  const close = () => setOpenId(null)
  const explainSentence = (id: number) => {
    show(id)
    if (!explained.has(id)) void all.explain(lessonId, sentences, id)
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
        request: all.requestFor(lessonId, openSentence.id),
        canExplain: all.canExplain,
        position: index === -1 ? null : { index, total: order.length },
        step,
        close,
        explain: () => explainSentence(openSentence.id),
        regenerate: () => {
          if (explained.has(openSentence.id)) {
            void all.explain(lessonId, sentences, openSentence.id, true)
          }
        },
        remove: () => {
          const entry = explained.get(openSentence.id)
          if (entry) void all.remove(lessonId, openSentence.id, entry)
        },
      }
    : null

  return {
    explained,
    panel,
    canOpen: (id: number) => all.canExplain || explained.has(id),
    close,
    explain: explainSentence,
  }
}
