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
import { TokenDialog } from '@/components/favorites/token-unlock'
import {
  clearStoredToken,
  getStoredToken,
  isUnauthorized,
  isUnavailable,
  setStoredToken,
} from '@/lib/api-client'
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

export type FavoritesStatus = 'loading' | 'ready' | 'locked' | 'off' | 'error'

type PendingChange = { change: FavoritesChange; at: string }

const RESOLVED = Promise.resolve()

type FavoritesContextValue = {
  favorites: Favorites
  status: FavoritesStatus
  tryToken: (token: string) => Promise<boolean>
  toggle: (
    lesson: string,
    sentences: { id: number; text: string }[],
    ids: number[],
  ) => Promise<void>
  loadLessons: (signal: AbortSignal) => Promise<FavoriteLesson[] | null>
}

const Context = createContext<FavoritesContextValue | null>(null)

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavoritesState] = useState<Favorites>(NO_FAVORITES)
  const [status, setStatus] = useState<FavoritesStatus>('loading')
  const favoritesRef = useRef(favorites)
  const statusRef = useRef(status)
  const confirmed = useRef(NO_FAVORITES)
  const pending = useRef<PendingChange[]>([])
  const queue = useRef<Promise<void>>(RESOLVED)

  const setFavorites = (next: Favorites) => {
    favoritesRef.current = next
    setFavoritesState(next)
  }
  const setStatusBoth = (next: FavoritesStatus) => {
    statusRef.current = next
    setStatus(next)
  }

  const publishFavorites = () =>
    setFavorites(
      pending.current.reduce(
        (base, { change, at }) => applyChange(base, change, at),
        confirmed.current,
      ),
    )

  const lock = () => {
    clearStoredToken()
    confirmed.current = NO_FAVORITES
    setFavorites(NO_FAVORITES)
    setStatusBoth('locked')
  }

  const onLoaded = useEffectEvent((next: Favorites) => {
    confirmed.current = next
    publishFavorites()
    setStatusBoth('ready')
  })
  const onLoadError = useEffectEvent((error: unknown) => {
    if (isUnauthorized(error)) {
      lock()
    } else if (isUnavailable(error)) {
      setStatusBoth('off')
    } else {
      console.error(error)
      setStatusBoth('error')
    }
  })

  useEffect(() => {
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
  }, [])

  const tryToken = async (token: string) => {
    await queue.current
    try {
      confirmed.current = await fetchFavorites({ token })
    } catch (error) {
      if (isUnauthorized(error)) {
        return false
      }
      throw error
    }
    setStoredToken(token)
    publishFavorites()
    setStatusBoth('ready')
    return true
  }

  const [asking, setAsking] = useState(false)
  const answer = useRef<((ok: boolean) => void) | null>(null)
  const unlock = () =>
    new Promise<boolean>((resolve) => {
      answer.current?.(false)
      answer.current = resolve
      setAsking(true)
    })
  const closeDialog = (ok: boolean) => {
    answer.current?.(ok)
    answer.current = null
    setAsking(false)
  }

  const toggle: FavoritesContextValue['toggle'] = async (
    lesson,
    sentences,
    ids,
  ) => {
    if (statusRef.current === 'locked' && !(await unlock())) {
      return
    }
    if (statusRef.current !== 'ready') {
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

    const send = async () => {
      if (statusRef.current !== 'ready') {
        return
      }
      try {
        confirmed.current = await saveFavoriteChange(next)
      } catch (error) {
        if (isUnauthorized(error)) {
          lock()
        } else {
          console.error(error)
          window.alert('收藏没有保存，请稍后再试')
          // Re-read in case the write reached the server.
          try {
            confirmed.current = await fetchFavorites()
          } catch (refreshError) {
            if (isUnauthorized(refreshError)) {
              lock()
            } else {
              console.error(refreshError)
            }
          }
        }
      }
    }

    queue.current = queue.current.then(send).finally(() => {
      pending.current.shift()
      if (statusRef.current === 'ready') {
        publishFavorites()
      }
    })
    await queue.current
  }

  const loadLessons: FavoritesContextValue['loadLessons'] = async (signal) => {
    await queue.current
    signal.throwIfAborted()
    if (statusRef.current !== 'ready') {
      return null
    }
    const token = getStoredToken()
    try {
      return await fetchFavoriteLessons(signal)
    } catch (error) {
      if (
        isUnauthorized(error) &&
        !signal.aborted &&
        statusRef.current === 'ready' &&
        token === getStoredToken()
      ) {
        lock()
        return null
      }
      throw error
    }
  }

  return (
    <Context value={{ favorites, status, tryToken, toggle, loadLessons }}>
      {children}
      {asking && (
        <TokenDialog
          onSubmit={async (token) => {
            const ok = await tryToken(token)
            if (ok) {
              closeDialog(true)
            }
            return ok
          }}
          onClose={() => closeDialog(false)}
        />
      )}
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
