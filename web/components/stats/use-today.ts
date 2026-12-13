'use client'

import { useEffect, useState } from 'react'
import { localDay } from '@/lib/stats/model'

/** Today's date, moving on at midnight and whenever the page is shown again. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date())

  useEffect(() => {
    let timer: number
    const syncDay = () => {
      const now = new Date()
      setToday((prev) => (localDay(prev) === localDay(now) ? prev : now))
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      )
      timer = window.setTimeout(
        syncDay,
        nextMidnight.getTime() - now.getTime() + 1000,
      )
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        window.clearTimeout(timer)
        syncDay()
      }
    }
    timer = window.setTimeout(syncDay, 0)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return today
}
