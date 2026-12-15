'use client'

import { useEffect } from 'react'
import { listen } from '@/lib/dom'
import {
  flushStats,
  loadStats,
  restoreStats,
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
    void restoreStats().then(() => {
      void loadStats(signal)
    })
    const timer = window.setInterval(sync, UPLOAD_EVERY_MS)
    listen(window, { online: sync }, signal)
    listen(
      document,
      {
        visibilitychange: () => {
          if (document.visibilityState === 'hidden') void flushStats(true)
        },
      },
      signal,
    )
    return () => {
      controller.abort()
      window.clearInterval(timer)
      stopStats()
    }
  }, [])
  return null
}
