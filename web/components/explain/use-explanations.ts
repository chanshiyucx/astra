'use client'

import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { getSession } from '@/lib/access'
import { HttpError, isNotConfigured, isUnauthorized } from '@/lib/api-client'
import { listen } from '@/lib/dom'
import {
  clearExplainError,
  EMPTY_EXPLANATIONS,
  explainRequestKey,
  explainStore,
  mergeExplainRead,
  runExclusiveExplain,
  setExplainRequest,
  setExplanationEntry,
  snapshotLessonVersions,
  type ExplainRequestState,
} from '@/lib/explain/cache'
import {
  deleteExplanation,
  explainErrorMessage,
  fetchExplanations,
  requestExplanation,
} from '@/lib/explain/client'
import type { ExplanationEntry } from '@/lib/explain/model'
import type { FavoriteItem, FavoriteSection } from '@/lib/favorites/playlist'
import { placeRecords, type PlainSentence } from '@/lib/sentence-records'

export type { ExplainRequestState }

const RETRY_MS = 2000

export type ExplainPanelModel = {
  sentence: PlainSentence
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

/**
 * Reads the saved explanations into the shared cache until `signal` aborts.
 * A transient failure is retried once.
 */
function loadExplanations(lessonIds: string[], signal: AbortSignal): void {
  const session = getSession()
  const stopped = () => signal.aborted || session !== getSession()
  let retried = false
  let reconciled = false
  const load = async (ids: string[]): Promise<void> => {
    if (stopped()) return
    try {
      // Each update replaces one lesson's Map. Its identity is our read version.
      const before = snapshotLessonVersions(ids)
      const next = await fetchExplanations(ids, signal)
      if (stopped()) return
      const stale = mergeExplainRead(before, next)
      // Keep unaffected results. Reconcile only the raced lessons, once.
      if (reconciled || !stale.length) return
      reconciled = true
      return load(stale)
    } catch (error) {
      if (stopped() || isUnauthorized(error) || isNotConfigured(error)) return
      const transient =
        error instanceof HttpError
          ? error.status >= 500
          : error instanceof TypeError
      if (retried || !transient) {
        console.error(error)
        return
      }
      retried = true
      const retryOnce = () => void load(ids)
      if (navigator.onLine) {
        const timer = window.setTimeout(retryOnce, RETRY_MS)
        signal.addEventListener('abort', () => window.clearTimeout(timer))
      } else {
        listen(window, { online: retryOnce }, signal, { once: true })
      }
    }
  }
  void load(lessonIds)
}

function useSavedExplanations(lessonIds: string[]) {
  const key = lessonIds.join('\n')
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    loadExplanations(key.split('\n'), controller.signal)
    return () => controller.abort()
  }, [key])
}

function useExplanations(lessonIds: string[]) {
  const { favorites, status, toggle } = useFavoritesContext()
  useSavedExplanations(lessonIds)
  const enabled = useStore(explainStore, (s) => s.enabled)
  const lessons = useStore(explainStore, (s) => s.lessons)
  const requests = useStore(explainStore, (s) => s.requests)

  const requestFor = (lesson: string, id: number) =>
    requests.get(explainRequestKey(lesson, id))

  const failed = (
    lesson: string,
    id: number,
    error: unknown,
    deleting: boolean,
  ) => {
    if (isUnauthorized(error)) {
      setExplainRequest(lesson, id, null)
      return
    }
    console.error(error)
    setExplainRequest(lesson, id, {
      status: 'error',
      deleting,
      message: deleting
        ? 'Couldn’t delete this explanation. Try again.'
        : explainErrorMessage(error),
    })
  }

  const explain = (
    lesson: string,
    sentences: PlainSentence[],
    id: number,
    regenerate = false,
  ) =>
    runExclusiveExplain(lesson, id, async () => {
      const session = getSession()
      // Snapshot before waiting so an unfavorite while loading isn't undone.
      const wasFavorited = placeRecords(
        favorites.lessons[lesson] ?? [],
        sentences,
      ).has(id)
      setExplainRequest(lesson, id, { status: 'loading' })
      try {
        const { entry, created } = await requestExplanation(
          lesson,
          id,
          regenerate,
        )
        if (session !== getSession()) return
        setExplanationEntry(lesson, id, entry)
        setExplainRequest(lesson, id, null)
        if (!created) return
        if (!wasFavorited) void toggle(lesson, sentences, [id], 'add')
      } catch (error) {
        if (session !== getSession()) return
        failed(lesson, id, error, false)
      }
    })

  const remove = (lesson: string, id: number, entry: ExplanationEntry) =>
    runExclusiveExplain(lesson, id, async () => {
      const session = getSession()
      setExplainRequest(lesson, id, { status: 'deleting' })
      try {
        await deleteExplanation(lesson, entry)
        if (session !== getSession()) return
        setExplanationEntry(lesson, id)
        setExplainRequest(lesson, id, null)
      } catch (error) {
        if (session !== getSession()) return
        failed(lesson, id, error, true)
      }
    })

  return {
    canExplain: Boolean(enabled && status === 'ready'),
    lessons,
    explain,
    remove,
    clearError: clearExplainError,
    requestFor,
  }
}

export function useLessonExplain(lessonId: string, sentences: PlainSentence[]) {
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

// FavoritesPlayer remounts when the playlist changes, so an index identifies
// the same sentence even when refreshing the list replaces its objects.
export function useFavoritesExplain(
  sections: FavoriteSection[],
  items: FavoriteItem[],
) {
  const { lessons, canExplain, explain, remove, clearError, requestFor } =
    useExplanations(sections.map(({ lesson }) => lesson.id))
  const [expanded, setExpanded] = useState<number | null>(null)
  const entryFor = ({ lesson, sentence }: FavoriteItem) =>
    lessons[lesson.id]?.get(sentence.id)
  const canOpen = (item: FavoriteItem) => canExplain || !!entryFor(item)
  const close = () => setExpanded(null)
  const show = (index: number) => {
    const item = items[index]
    const { lesson, sentence } = item
    clearError(lesson.id, sentence.id)
    setExpanded(index)
    if (!entryFor(item)) void explain(lesson.id, lesson.sentences, sentence.id)
  }

  const item = expanded === null ? null : items[expanded]
  const entry = item ? entryFor(item) : undefined
  const request = item
    ? requestFor(item.lesson.id, item.sentence.id)
    : undefined
  const card =
    item && (entry || request)
      ? {
          entry,
          request,
          canExplain,
          onExplain: () =>
            void explain(
              item.lesson.id,
              item.lesson.sentences,
              item.sentence.id,
              !!entry,
            ),
          onDelete: () => {
            if (entry) void remove(item.lesson.id, item.sentence.id, entry)
          },
          onDismiss: close,
        }
      : null

  return { entryFor, canOpen, show, close, expanded, card }
}
