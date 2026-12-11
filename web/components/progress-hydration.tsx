'use client'

import { useEffect } from 'react'
import { useProgress } from '@/lib/progress'

/** Reads the saved progress once, after the first render so it matches the server's HTML. */
export function ProgressHydration() {
  useEffect(() => {
    void useProgress.persist.rehydrate()
  }, [])
  return null
}
