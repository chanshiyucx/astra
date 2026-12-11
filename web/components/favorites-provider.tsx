'use client'

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { TokenUnlock } from '@/components/favorites/token-unlock'
import {
  applyChange,
  favoritesSchema,
  NO_FAVORITES,
  type Favorite,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites'

/** Each device asks for the token once and keeps it here. */
const TOKEN_KEY = 'astra.favorites-token'
const API = '/api/favorites'

/** "off": the site has no favorites set up; "locked": this device has no valid token yet. */
export type FavoritesStatus = 'loading' | 'ready' | 'locked' | 'off'

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`)
  }
}

/** A request to the favorites API with this device's token. */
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
  /** Try a token: kept and loaded with if right; resolves to whether it was. */
  tryToken: (token: string) => Promise<boolean>
  /**
   * Change one lesson's favorites. `build` gets that lesson's favorites as they are now and
   * returns the change, or null for none. Shows at once; requests go out one at a time, in order.
   */
  change: (
    lesson: string,
    build: (current: Favorite[]) => FavoritesChange | null,
  ) => Promise<void>
  /** Resolves once every change made so far has been saved (or has failed). */
  saved: () => Promise<void>
}

const Context = createContext<FavoritesContext | null>(null)

/** Favorite sentences for the whole site, loaded once and shared by the sidebar and the pages. */
export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavoritesState] = useState<Favorites>(NO_FAVORITES)
  const [status, setStatus] = useState<FavoritesStatus>('loading')
  // The latest list for callbacks, and the chain that keeps requests in order.
  const favoritesRef = useRef(favorites)
  const statusRef = useRef(status)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const setFavorites = useCallback((next: Favorites) => {
    favoritesRef.current = next
    setFavoritesState(next)
  }, [])
  const setStatusBoth = useCallback((next: FavoritesStatus) => {
    statusRef.current = next
    setStatus(next)
  }, [])

  const load = useCallback(
    () =>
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
            // 503: not set up on this site. Anything else also hides favorites until a reload.
            if (!(e instanceof HttpError && e.status === 503)) {
              console.error(e)
            }
            setStatusBoth('off')
          }
          return false
        },
      ),
    [setFavorites, setStatusBoth],
  )

  useEffect(() => {
    void load()
  }, [load])

  const tryToken = useCallback(
    (token: string) => {
      localStorage.setItem(TOKEN_KEY, token)
      return load()
    },
    [load],
  )

  // Changing favorites on a locked device asks for the token in a dialog first.
  const [asking, setAsking] = useState(false)
  const answer = useRef<((ok: boolean) => void) | null>(null)
  const unlock = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        answer.current?.(false)
        answer.current = resolve
        setAsking(true)
      }),
    [],
  )
  const closeDialog = useCallback((ok: boolean) => {
    answer.current?.(ok)
    answer.current = null
    setAsking(false)
  }, [])

  const change = useCallback<FavoritesContext['change']>(
    async (lesson, build) => {
      const now = statusRef.current
      if (now === 'loading' || now === 'off') {
        return
      }
      if (now === 'locked' && !(await unlock())) {
        return
      }
      const next = build(favoritesRef.current.lessons[lesson] ?? [])
      if (!next || next.sentences.length === 0) {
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
          // A 401 here means the token changed: load() forgets it and the token is asked again.
          await load()
        }
      }
      queue.current = queue.current.then(send)
      await queue.current
    },
    [unlock, setFavorites, load],
  )

  const saved = useCallback(() => queue.current, [])

  return (
    <Context value={{ favorites, status, tryToken, change, saved }}>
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

/** The token field over the page, for a change made before this device has the token. */
function TokenDialog({
  onSubmit,
  onClose,
}: {
  onSubmit: (token: string) => Promise<boolean>
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        onClose()
      }
    }
    // Capture, so Esc closes this before the player sees it.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal
      aria-label="输入收藏口令"
      className="fixed inset-0 z-50 grid place-items-center p-6"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="关闭"
        onClick={onClose}
        className="absolute inset-0 bg-text/20 backdrop-blur-[2px]"
      />
      <div className="relative flex w-full max-w-sm justify-center rounded-2xl bg-base p-8 shadow-card">
        <TokenUnlock onSubmit={onSubmit} />
      </div>
    </div>
  )
}
