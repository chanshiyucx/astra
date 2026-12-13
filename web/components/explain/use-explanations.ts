'use client'

import { useEffect, useRef, useState } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { getSession } from '@/lib/access'
import { HttpError, isNotConfigured, isUnauthorized } from '@/lib/api-client'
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
import { placeFavorites } from '@/lib/favorites/model'

export type ExplainRequestState =
  | { status: 'loading' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; deleting: boolean }

const requestKey = (lesson: string, id: number) => `${lesson}\n${id}`
const EMPTY_EXPLANATIONS: ReadonlyMap<number, ExplanationEntry> = new Map()

/**
 * The stored explanations of these lessons and the requests in flight.
 * While a changed list loads, the previous explanations stay on screen.
 */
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
          window.addEventListener('online', retryOnce, { once: true, signal })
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

  const explain = async (
    lesson: string,
    sentences: { id: number; text: string }[],
    id: number,
    regenerate = false,
  ) => {
    const k = requestKey(lesson, id)
    if (inFlightRef.current.has(k)) return
    inFlightRef.current.add(k)
    const session = getSession()
    setRequest(lesson, id, { status: 'loading' })
    try {
      const { entry, created } = await requestExplanation(
        lesson,
        id,
        regenerate,
      )
      update(lesson, id, entry)
      setRequest(lesson, id, null)
      if (!created || session !== getSession()) return
      // Respect an unfavorite while waiting. 'add' also checks the latest state.
      const before = favorites.lessons[lesson] ?? []
      if (!placeFavorites(before, sentences).has(id)) {
        void toggle(lesson, sentences, [id], 'add')
      }
    } catch (error) {
      failed(lesson, id, error, false)
    } finally {
      inFlightRef.current.delete(k)
    }
  }

  const remove = async (
    lesson: string,
    id: number,
    entry: ExplanationEntry,
  ) => {
    const k = requestKey(lesson, id)
    if (inFlightRef.current.has(k)) return
    inFlightRef.current.add(k)
    setRequest(lesson, id, { status: 'deleting' })
    try {
      await deleteExplanation(lesson, entry)
      update(lesson, id)
      setRequest(lesson, id, null)
    } catch (error) {
      failed(lesson, id, error, true)
    } finally {
      inFlightRef.current.delete(k)
    }
  }

  return {
    /** Whether new explanations can be requested; stored ones show either way. */
    canExplain: Boolean(loaded?.enabled && status === 'ready'),
    lessons: loaded?.lessons ?? {},
    explain,
    remove,
    clearError,
    requestFor,
  }
}

/**
 * One lesson's explanations, placed on its sentences, and the panel: which
 * sentence it shows and its place among the explained ones.
 */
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

  return {
    canExplain: all.canExplain,
    explained,
    /** Whether Explain is offered for a sentence: new or already explained. */
    canOpen: (id: number) => all.canExplain || explained.has(id),
    openSentence:
      openId === null ? undefined : sentences.find((s) => s.id === openId),
    /** The open sentence's place among the explained ones, if it is one. */
    position: index === -1 ? null : { index, total: order.length },
    /** Opens the next or previous explained sentence, wrapping around. */
    step: (direction: -1 | 1) => {
      const n = order.length
      if (n === 0) return
      const from = index === -1 ? (direction === 1 ? -1 : 0) : index
      show(order[(from + direction + n) % n])
    },
    close: () => setOpenId(null),
    explain: (id: number) => {
      show(id)
      if (!explained.has(id)) void all.explain(lessonId, sentences, id)
    },
    regenerate: (id: number) => {
      if (explained.has(id)) void all.explain(lessonId, sentences, id, true)
    },
    remove: (id: number) => {
      const entry = explained.get(id)
      if (entry) all.remove(lessonId, id, entry)
    },
    requestFor: (id: number) => all.requestFor(lessonId, id),
  }
}
