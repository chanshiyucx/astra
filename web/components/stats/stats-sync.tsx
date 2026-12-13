'use client'

import { useEffect } from 'react'
import { STATS_PATH } from '@/lib/routes'
import {
  flushStats,
  loadStats,
  statsStore,
  stopStats,
} from '@/lib/stats/recorder'

const UPLOAD_EVERY_MS = 60_000

export function StatsSync() {
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const sync = () => {
      const { status } = statsStore.getState()
      if (status === 'off') return
      if (status === 'ready') void flushStats()
      else void loadStats(signal)
    }
    void statsStore.persist.rehydrate().then(() => {
      if (signal.aborted) return
      // Opening the stats page directly needs the sentence counts anyway,
      // so ask for them in the first read instead of a second request.
      void loadStats(signal, window.location.pathname === STATS_PATH)
    })
    const timer = setInterval(sync, UPLOAD_EVERY_MS)
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flushStats(true)
    }
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', onHide)
      stopStats()
    }
  }, [])
  return null
}
