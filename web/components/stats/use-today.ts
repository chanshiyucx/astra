'use client'

import { useSyncExternalStore } from 'react'
import { listen } from '@/lib/dom'
import { localDay } from '@/lib/stats/model'

let today: Date | null = null

/** The same Date until the local day changes, so React sees no change before then. */
function readToday(): Date {
  const now = new Date()
  if (!today || localDay(today) !== localDay(now)) today = now
  return today
}

/** Rechecks the day just after the next midnight and whenever the page is shown again. */
function subscribe(onChange: () => void): () => void {
  const ac = new AbortController()
  let timer = 0
  const schedule = () => {
    const now = new Date()
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    )
    timer = window.setTimeout(
      () => {
        onChange()
        schedule()
      },
      nextMidnight.getTime() - now.getTime() + 1000,
    )
  }
  schedule()
  listen(
    document,
    {
      visibilitychange: () => {
        if (document.visibilityState !== 'visible') return
        window.clearTimeout(timer)
        onChange()
        schedule()
      },
    },
    ac.signal,
  )
  return () => {
    ac.abort()
    window.clearTimeout(timer)
  }
}

/**
 * Today's date, moving on at midnight and whenever the page is shown again.
 * Null on the server and while hydrating: a prerender has no "today".
 */
export function useToday(): Date | null {
  return useSyncExternalStore(subscribe, readToday, () => null)
}
