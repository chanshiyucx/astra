'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Sentence } from '@/lib/content'
import {
  applyChange,
  favoritesSchema,
  NO_FAVORITES,
  placeFavorites,
  type Favorites,
  type FavoritesChange,
} from '@/lib/favorites'

/** Each device asks for the token once and keeps it here. */
const TOKEN_KEY = 'astra.favorites-token'
const API = '/api/favorites'

/** "off": the site has no favorites set up; "locked": this device has no valid token yet. */
type Status = 'loading' | 'ready' | 'locked' | 'off'

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`${API}: HTTP ${status}`)
  }
}

async function call(init?: RequestInit): Promise<Favorites> {
  const token = localStorage.getItem(TOKEN_KEY)
  const res = await fetch(API, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  if (!res.ok) {
    throw new HttpError(res.status)
  }
  return favoritesSchema.parse(await res.json())
}

/**
 * This lesson's favorite sentences, saved on the server for every device. Changes show at
 * once and are sent one at a time, in order; if one fails, the list is reloaded from the server.
 */
export function useFavorites(lessonId: string, sentences: Sentence[]) {
  const [favorites, setFavoritesState] = useState<Favorites>(NO_FAVORITES)
  const [status, setStatus] = useState<Status>('loading')
  // The latest list for callbacks, and the chain that keeps requests in order.
  const favoritesRef = useRef(favorites)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const setFavorites = useCallback((next: Favorites) => {
    favoritesRef.current = next
    setFavoritesState(next)
  }, [])

  /** Fetch the list; resolves to true if this device may use favorites. */
  const load = useCallback(
    () =>
      call().then(
        (list) => {
          setFavorites(list)
          setStatus('ready')
          return true
        },
        (e: unknown) => {
          if (e instanceof HttpError && e.status === 401) {
            localStorage.removeItem(TOKEN_KEY)
            setStatus('locked')
          } else {
            // 503: not set up on this site. Anything else also hides favorites until a reload.
            if (!(e instanceof HttpError && e.status === 503)) {
              console.error(e)
            }
            setStatus('off')
          }
          return false
        },
      ),
    [setFavorites],
  )

  useEffect(() => {
    void load()
  }, [load])

  /** Ask for the token, then load with it. */
  const unlock = useCallback(async () => {
    const token = window.prompt('输入收藏口令（每台设备只需输入一次）')?.trim()
    if (!token) {
      return false
    }
    localStorage.setItem(TOKEN_KEY, token)
    const ok = await load()
    if (!ok && localStorage.getItem(TOKEN_KEY) === null) {
      window.alert('口令不对')
    }
    return ok
  }, [load])

  // Sentence id → the favorite marking it.
  const placed = useMemo(
    () => placeFavorites(favorites.lessons[lessonId] ?? [], sentences),
    [favorites, lessonId, sentences],
  )
  const ids = useMemo(() => new Set(placed.keys()), [placed])

  /** Favorite these sentences, or, if all of them already are, remove them. */
  const toggle = useCallback(
    async (sentenceIds: number[]) => {
      if (
        status === 'loading' ||
        status === 'off' ||
        sentenceIds.length === 0
      ) {
        return
      }
      if (status === 'locked' && !(await unlock())) {
        return
      }
      const current = placeFavorites(
        favoritesRef.current.lessons[lessonId] ?? [],
        sentences,
      )
      const on = !sentenceIds.every((id) => current.has(id))
      const byId = new Map(sentences.map((s) => [s.id, s]))
      const change: FavoritesChange = {
        lesson: lessonId,
        on,
        // Add by the sentence as shown now; remove the favorites as they are stored.
        sentences: on
          ? sentenceIds
              .filter((id) => !current.has(id) && byId.has(id))
              .map((id) => ({ sentence: id, text: byId.get(id)!.text }))
          : sentenceIds.map((id) => {
              const f = current.get(id)!
              return { sentence: f.sentence, text: f.text }
            }),
      }
      setFavorites(
        applyChange(favoritesRef.current, change, new Date().toISOString()),
      )
      const send = async () => {
        try {
          setFavorites(
            await call({ method: 'POST', body: JSON.stringify(change) }),
          )
        } catch (e) {
          console.error(e)
          window.alert(
            e instanceof HttpError && e.status === 401
              ? '收藏口令已失效，请重新输入'
              : '收藏没有保存，请稍后再试',
          )
          await load()
        }
      }
      queue.current = queue.current.then(send)
      await queue.current
    },
    [status, unlock, lessonId, sentences, setFavorites, load],
  )

  return { ids, toggle, enabled: status !== 'off' && status !== 'loading' }
}
