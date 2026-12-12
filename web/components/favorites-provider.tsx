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
import { TokenUnlock } from '@/components/favorites/token-unlock'
import {
  applyChange,
  favoritesSchema,
  NO_FAVORITES,
  toggleChange,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites'
import { callFavorites, HttpError, TOKEN_KEY } from '@/lib/favorites-client'

type FavoritesStatus = 'loading' | 'ready' | 'locked' | 'off' | 'error'

type PendingChange = { change: FavoritesChange; at: string }

const RESOLVED = Promise.resolve()

type FavoritesContext = {
  favorites: Favorites
  status: FavoritesStatus
  tryToken: (token: string) => Promise<boolean>
  toggle: (
    lesson: string,
    sentences: { id: number; text: string }[],
    ids: number[],
  ) => Promise<void>
  saved: () => Promise<void>
}

const Context = createContext<FavoritesContext | null>(null)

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
    localStorage.removeItem(TOKEN_KEY)
    confirmed.current = NO_FAVORITES
    setFavorites(NO_FAVORITES)
    setStatusBoth('locked')
  }

  const onLoaded = useEffectEvent((next: Favorites) => {
    confirmed.current = next
    publishFavorites()
    setStatusBoth('ready')
  })
  const onLoadError = useEffectEvent((e: unknown) => {
    if (e instanceof HttpError && e.status === 401) {
      lock()
    } else if (e instanceof HttpError && e.status === 503) {
      setStatusBoth('off')
    } else {
      console.error(e)
      setStatusBoth('error')
    }
  })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    callFavorites('', { signal })
      .then((body) => favoritesSchema.parse(body))
      .then(
        (next) => {
          if (!signal.aborted) {
            onLoaded(next)
          }
        },
        (e: unknown) => {
          if (!signal.aborted) {
            onLoadError(e)
          }
        },
      )
    return () => controller.abort()
  }, [])

  const tryToken = async (token: string) => {
    await queue.current
    try {
      const body = await callFavorites('', {
        headers: { Authorization: `Bearer ${token}` },
      })
      confirmed.current = favoritesSchema.parse(body)
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        return false
      }
      throw e
    }
    localStorage.setItem(TOKEN_KEY, token)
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

  const toggle: FavoritesContext['toggle'] = async (lesson, sentences, ids) => {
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
        const body = await callFavorites('', {
          method: 'POST',
          body: JSON.stringify(next),
        })
        confirmed.current = favoritesSchema.parse(body)
      } catch (e) {
        if (e instanceof HttpError && e.status === 401) {
          lock()
        } else {
          console.error(e)
          window.alert('收藏没有保存，请稍后再试')
          // Re-read in case the write reached the server.
          try {
            confirmed.current = favoritesSchema.parse(await callFavorites())
          } catch (refreshError) {
            if (
              refreshError instanceof HttpError &&
              refreshError.status === 401
            ) {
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

  const saved = () => queue.current

  return (
    <Context value={{ favorites, status, tryToken, toggle, saved }}>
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

export function useFavoritesContext(): FavoritesContext {
  const context = use(Context)
  if (!context) {
    throw new Error(
      'useFavoritesContext must be used inside <FavoritesProvider>',
    )
  }
  return context
}

function TokenDialog({
  onSubmit,
  onClose,
}: {
  onSubmit: (token: string) => Promise<boolean>
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Ignore drags that start inside the dialog.
  const pressedOutside = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label="输入收藏口令"
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget) {
          e.currentTarget.close()
        }
      }}
      // Ignore the close event from Strict Mode's effect replay.
      onClose={(e) => {
        if (!e.currentTarget.open) {
          onClose()
        }
      }}
      className="m-auto w-[min(calc(100%-3rem),24rem)] rounded-2xl border-0 bg-base p-0 text-text shadow-card backdrop:bg-text/20 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex justify-center p-8">
        <TokenUnlock onSubmit={onSubmit} />
      </div>
    </dialog>
  )
}
