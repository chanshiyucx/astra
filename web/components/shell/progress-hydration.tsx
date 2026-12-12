'use client'

import { useEffect } from 'react'
import { progressStore } from '@/lib/progress/local'

export function ProgressHydration() {
  useEffect(() => {
    void progressStore.persist.rehydrate()
  }, [])
  return null
}
