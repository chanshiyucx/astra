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

const listeners = new Set<() => void>()
let controller: AbortController | null = null
let timer = 0

function notify() {
  for (const onChange of [...listeners]) onChange()
}

function scheduleNextMidnight() {
  window.clearTimeout(timer)
  timer = 0
  if (listeners.size === 0) return
  const now = new Date()
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  )
  timer = window.setTimeout(
    () => {
      notify()
      scheduleNextMidnight()
    },
    nextMidnight.getTime() - now.getTime() + 1000,
  )
}

/** Rechecks the day just after the next midnight and whenever the page is shown again. */
function subscribe(onChange: () => void): () => void {
  const first = listeners.size === 0
  listeners.add(onChange)
  if (first) {
    controller = new AbortController()
    scheduleNextMidnight()
    listen(
      document,
      {
        visibilitychange: () => {
          if (document.visibilityState !== 'visible') return
          notify()
          scheduleNextMidnight()
        },
      },
      controller.signal,
    )
  }
  return () => {
    if (!listeners.delete(onChange)) return
    if (listeners.size === 0) {
      controller?.abort()
      controller = null
      window.clearTimeout(timer)
      timer = 0
    }
  }
}

/**
 * Today's date, moving on at midnight and whenever the page is shown again.
 * Null on the server and while hydrating: a prerender has no "today".
 */
export function useToday(): Date | null {
  return useSyncExternalStore(subscribe, readToday, () => null)
}
