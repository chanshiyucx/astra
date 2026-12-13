'use client'

import { CloseRegular } from '@mingcute/react/core-regular/close'
import { useSelectedLayoutSegment } from 'next/navigation'
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { getSession } from '@/lib/access'
import { isNotConfigured, isUnauthorized } from '@/lib/api-client'
import { listen } from '@/lib/dom'
import {
  fetchFavoriteLessons,
  fetchFavorites,
  saveFavoriteChange,
} from '@/lib/favorites/client'
import {
  applyChange,
  NO_FAVORITES,
  toggleChange,
  type FavoriteLesson,
  type Favorites,
  type FavoritesChange,
  type FavoriteSentence,
} from '@/lib/favorites/model'
import { placeRecords } from '@/lib/sentence-records'

export type FavoritesStatus = 'loading' | 'ready' | 'off' | 'error'

type PendingChange = { change: FavoritesChange; at: string }

const RESOLVED = Promise.resolve()
const RETRY_LOAD_MS = 30_000
const SAVE_ERROR_MS = 6000

type FavoritesContextValue = {
  favorites: Favorites
  groups: FavoriteLesson[] | null
  playable: Map<string, number>
  kept: Set<FavoriteSentence>
  status: FavoritesStatus
  toggle: (
    lesson: string,
    sentences: { id: number; text: string }[],
    ids: number[],
    mode?: 'toggle' | 'add',
  ) => Promise<void>
  playlistFailed: boolean
  retryPlaylist: () => void
}

const Context = createContext<FavoritesContextValue | null>(null)

export function FavoritesProvider({
  initialFavorites,
  children,
}: {
  initialFavorites?: Favorites
  children: ReactNode
}) {
  const [favorites, setFavoritesState] = useState(
    initialFavorites ?? NO_FAVORITES,
  )
  const [status, setStatus] = useState<FavoritesStatus>(
    initialFavorites ? 'ready' : 'loading',
  )
  const [groups, setGroups] = useState<FavoriteLesson[] | null>(null)
  const onFavorites = useSelectedLayoutSegment() === 'favorites'
  const [playlistFailed, setPlaylistFailed] = useState(false)
  // A failure belongs to this visit. Returning starts a fresh playlist request.
  if (!onFavorites && playlistFailed) setPlaylistFailed(false)
  const retryPlaylist = () => setPlaylistFailed(false)
  const showSaveErrorRef = useRef<((message: string) => void) | null>(null)

  // Keep removed rows for undo, but never offer a sidebar jump to a missing track.
  const playable = new Map<string, number>()
  const kept = new Set<FavoriteSentence>()
  for (const group of groups ?? []) {
    const placed = placeRecords(
      favorites.lessons[group.id] ?? [],
      group.sentences,
    )
    playable.set(group.id, placed.size)
    for (const sentence of group.sentences) {
      if (placed.has(sentence.id)) kept.add(sentence)
    }
  }
  const favoritesRef = useRef(favorites)
  const confirmed = useRef(favorites)
  const pending = useRef<PendingChange[]>([])
  const queue = useRef<Promise<void>>(RESOLVED)

  const setFavorites = (next: Favorites) => {
    favoritesRef.current = next
    setFavoritesState(next)
  }

  const publishFavorites = () =>
    setFavorites(
      pending.current.reduce(
        (base, { change, at }) => applyChange(base, change, at),
        confirmed.current,
      ),
    )

  const onLoaded = useEffectEvent((next: Favorites) => {
    confirmed.current = next
    publishFavorites()
    setStatus('ready')
  })
  const onLoadError = useEffectEvent((error: unknown) => {
    if (isNotConfigured(error)) {
      setStatus('off')
    } else {
      if (!isUnauthorized(error)) console.error(error)
      setStatus('error')
    }
  })

  // A playlist response already includes the counts. Fall back to the small
  // request only if the playlist failed or the reader left before it loaded.
  const needCounts =
    status !== 'ready' && status !== 'off' && (!onFavorites || playlistFailed)
  useEffect(() => {
    if (!needCounts) return
    const controller = new AbortController()
    const online = new AbortController()
    const { signal } = controller
    let loading = false
    let timer = 0
    const load = async () => {
      if (loading) return
      loading = true
      window.clearTimeout(timer)
      try {
        const next = await fetchFavorites({ signal })
        if (signal.aborted) return
        online.abort()
        onLoaded(next)
      } catch (error) {
        if (signal.aborted) return
        loading = false
        onLoadError(error)
        // Only an explicit configuration error or an expired session stops retries.
        if (isNotConfigured(error)) online.abort()
        else if (!isUnauthorized(error)) {
          timer = window.setTimeout(load, RETRY_LOAD_MS)
        }
      }
    }
    listen(window, { online: () => void load() }, online.signal)
    void load()
    return () => {
      controller.abort()
      online.abort()
      window.clearTimeout(timer)
    }
  }, [needCounts])

  const toggle: FavoritesContextValue['toggle'] = async (
    lesson,
    sentences,
    ids,
    mode,
  ) => {
    if (status !== 'ready') {
      return
    }
    const next = toggleChange(
      lesson,
      favoritesRef.current.lessons[lesson] ?? [],
      sentences,
      ids,
      mode,
    )
    if (next.sentences.length === 0) {
      return
    }
    const at = new Date().toISOString()
    pending.current.push({ change: next, at })
    setFavorites(applyChange(favoritesRef.current, next, at))

    const session = getSession()
    const send = async () => {
      if (session !== getSession()) {
        return
      }
      try {
        confirmed.current = await saveFavoriteChange(next)
      } catch (error) {
        if (isUnauthorized(error) || session !== getSession()) return
        console.error(error)
        showSaveErrorRef.current?.(
          'Couldn’t save your favorites. Please try again later.',
        )
        // Re-read in case the write reached the server.
        try {
          confirmed.current = await fetchFavorites()
        } catch (refreshError) {
          if (!isUnauthorized(refreshError)) console.error(refreshError)
        }
      }
    }

    queue.current = queue.current.then(send).finally(() => {
      pending.current.shift()
      if (session === getSession()) {
        publishFavorites()
      }
    })
    await queue.current
  }

  const loadPlaylist = useEffectEvent(async (signal: AbortSignal) => {
    // A retained player can still accept edits while the snapshot is loading.
    // Retry if a write started after the read, even if it already completed.
    while (!signal.aborted) {
      const writes = queue.current
      await writes
      signal.throwIfAborted()
      const snapshot = await fetchFavoriteLessons(signal)
      signal.throwIfAborted()
      if (writes !== queue.current) continue
      onLoaded(snapshot.favorites)
      setGroups(snapshot.groups)
      return
    }
  })

  const playlistEnabled = onFavorites && !playlistFailed && status !== 'off'
  useEffect(() => {
    if (!playlistEnabled) return
    const controller = new AbortController()
    const { signal } = controller
    loadPlaylist(signal).catch((error: unknown) => {
      if (signal.aborted || isUnauthorized(error)) return
      if (isNotConfigured(error)) {
        setStatus('off')
        return
      }
      console.error(error)
      setPlaylistFailed(true)
    })
    return () => controller.abort()
  }, [playlistEnabled])

  return (
    <Context
      value={{
        favorites,
        groups,
        kept,
        playable,
        status,
        toggle,
        playlistFailed,
        retryPlaylist,
      }}
    >
      {children}
      <SaveErrorToast showRef={showSaveErrorRef} />
    </Context>
  )
}

/** Keeps toast state isolated so showing an error never re-renders favorites consumers. */
function SaveErrorToast({
  showRef,
}: {
  showRef: RefObject<((message: string) => void) | null>
}) {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<number>(undefined)

  useEffect(() => {
    showRef.current = (next: string) => {
      window.clearTimeout(timer.current)
      setMessage(next)
      timer.current = window.setTimeout(() => setMessage(null), SAVE_ERROR_MS)
    }
    return () => {
      showRef.current = null
      window.clearTimeout(timer.current)
    }
  }, [showRef])

  if (!message) return null
  return (
    <div
      role="alert"
      className="toast-in fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-full border border-love/30 bg-surface px-4 py-2 text-xs font-medium text-text shadow-card"
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-love" />
      <span>{message}</span>
      <button
        type="button"
        onClick={() => {
          window.clearTimeout(timer.current)
          setMessage(null)
        }}
        aria-label="Dismiss"
        className="-mr-1.5 grid size-6 shrink-0 place-items-center rounded-full text-subtle transition-colors hover:bg-overlay hover:text-text"
      >
        <CloseRegular size={14} aria-hidden />
      </button>
    </div>
  )
}

export function useFavoritesContext(): FavoritesContextValue {
  const context = use(Context)
  if (!context) {
    throw new Error(
      'useFavoritesContext must be used inside <FavoritesProvider>',
    )
  }
  return context
}
