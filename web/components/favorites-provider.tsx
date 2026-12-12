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
} from '@/lib/favorites'

const TOKEN_KEY = 'astra.favorites-token'
const API = '/api/favorites'

export type FavoritesStatus = 'loading' | 'ready' | 'locked' | 'off'

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`)
  }
}

export async function callFavorites(
  path = '',
  init?: RequestInit,
): Promise<unknown> {
  const token = localStorage.getItem(TOKEN_KEY)
  const url = `${API}${path}`
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  if (!res.ok) {
    throw new HttpError(url, res.status)
  }
  return res.json()
}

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
  const queue = useRef<Promise<void>>(Promise.resolve())

  const setFavorites = (next: Favorites) => {
    favoritesRef.current = next
    setFavoritesState(next)
  }
  const setStatusBoth = (next: FavoritesStatus) => {
    statusRef.current = next
    setStatus(next)
  }

  const load = () =>
    callFavorites().then(
      (body) => {
        setFavorites(favoritesSchema.parse(body))
        setStatusBoth('ready')
        return true
      },
      (e: unknown) => {
        if (e instanceof HttpError && e.status === 401) {
          localStorage.removeItem(TOKEN_KEY)
          setStatusBoth('locked')
        } else {
          if (!(e instanceof HttpError && e.status === 503)) {
            console.error(e)
          }
          setStatusBoth('off')
        }
        return false
      },
    )

  const loadOnMount = useEffectEvent(() => void load())
  useEffect(() => {
    loadOnMount()
  }, [])

  const tryToken = (token: string) => {
    localStorage.setItem(TOKEN_KEY, token)
    return load()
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
    const now = statusRef.current
    if (now === 'loading' || now === 'off') {
      return
    }
    if (now === 'locked' && !(await unlock())) {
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
    setFavorites(
      applyChange(favoritesRef.current, next, new Date().toISOString()),
    )
    const send = async () => {
      try {
        const body = await callFavorites('', {
          method: 'POST',
          body: JSON.stringify(next),
        })
        setFavorites(favoritesSchema.parse(body))
      } catch (e) {
        console.error(e)
        if (!(e instanceof HttpError && e.status === 401)) {
          window.alert('收藏没有保存，请稍后再试')
        }
        await load()
      }
    }
    queue.current = queue.current.then(send)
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
  // Require both press and release on the backdrop so dragging out of the input does not close.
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
      // Strict Mode's remount reopens it before the first close event arrives: ignore that one.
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
