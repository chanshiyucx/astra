'use client'

import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { getSession } from '@/lib/access'
import { isUnauthorized, isUnavailable } from '@/lib/api-client'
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
} from '@/lib/favorites/model'

export type FavoritesStatus = 'loading' | 'ready' | 'off' | 'error'

type PendingChange = { change: FavoritesChange; at: string }

const RESOLVED = Promise.resolve()

type FavoritesContextValue = {
  favorites: Favorites
  status: FavoritesStatus
  toggle: (
    lesson: string,
    sentences: { id: number; text: string }[],
    ids: number[],
  ) => Promise<void>
  loadLessons: (signal: AbortSignal) => Promise<FavoriteLesson[] | null>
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
    if (isUnavailable(error)) {
      setStatus('off')
    } else {
      if (!isUnauthorized(error)) console.error(error)
      setStatus('error')
    }
  })

  useEffect(() => {
    // The unlock request already returned this session's favorites.
    if (initialFavorites) return
    const controller = new AbortController()
    const { signal } = controller
    fetchFavorites({ signal }).then(
      (next) => {
        if (!signal.aborted) {
          onLoaded(next)
        }
      },
      (error: unknown) => {
        if (!signal.aborted) {
          onLoadError(error)
        }
      },
    )
    return () => controller.abort()
  }, [initialFavorites])

  const toggle: FavoritesContextValue['toggle'] = async (
    lesson,
    sentences,
    ids,
  ) => {
    if (status !== 'ready') {
      return
    }
    const next = toggleChange(
      lesson,
      favoritesRef.current.lessons[lesson] ?? [],
      sentences,
      ids,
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
        window.alert('收藏没有保存，请稍后再试')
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

  const loadLessons: FavoritesContextValue['loadLessons'] = async (signal) => {
    await queue.current
    signal.throwIfAborted()
    if (status !== 'ready') {
      return null
    }
    return fetchFavoriteLessons(signal)
  }

  return (
    <Context value={{ favorites, status, toggle, loadLessons }}>
      {children}
    </Context>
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
