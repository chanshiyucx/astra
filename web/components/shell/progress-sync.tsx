'use client'

import { useEffect } from 'react'
import { isNotConfigured, isUnauthorized } from '@/lib/api-client'
import { fetchProgress, uploadProgress } from '@/lib/progress/client'
import { progressStore, useProgressLoaded } from '@/lib/progress/local'
import { createProgressSync } from '@/lib/progress/sync'

/** Sync only after local hydration inside the unlocked session. */
export function ProgressSync() {
  const loaded = useProgressLoaded()

  useEffect(() => {
    if (!loaded) return
    const sync = createProgressSync({
      fetchProgress,
      uploadProgress,
      shouldStop: (error) => isUnauthorized(error) || isNotConfigured(error),
    })
    const refresh = () => void sync.refresh()
    const onVisibility = () =>
      void sync.refresh(document.visibilityState === 'hidden')
    // The home page waits for this before resuming the last lesson.
    let active = true
    void sync.refresh().finally(() => {
      if (active) progressStore.setState({ remoteChecked: true })
    })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', refresh)
    return () => {
      active = false
      sync.stop()
      progressStore.setState({ remoteChecked: false })
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', refresh)
    }
  }, [loaded])

  return null
}
