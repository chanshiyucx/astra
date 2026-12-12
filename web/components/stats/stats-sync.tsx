'use client'

import { useEffect } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { flushStats, loadStats, statsStore } from '@/lib/stats/recorder'

const UPLOAD_EVERY_MS = 60_000

/** Loads the stats once the token works and uploads listening every minute and when the page is hidden. */
export function StatsSync() {
  // The favorites request verifies the shared token.
  const { status } = useFavoritesContext()

  useEffect(() => {
    void statsStore.persist.rehydrate()
    return () => {
      // Keep unsent listening, but wait for the next session's own sync.
      statsStore.setState({
        status: 'loading',
        server: null,
        lessons: [],
        syncedAt: null,
      })
    }
  }, [])

  useEffect(() => {
    if (status === 'ready') {
      const controller = new AbortController()
      void loadStats(controller.signal)
      return () => controller.abort()
    }
    if (status !== 'loading') {
      statsStore.setState({ status })
    }
  }, [status])

  useEffect(() => {
    const timer = setInterval(() => void flushStats(), UPLOAD_EVERY_MS)
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushStats(true)
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  return null
}
