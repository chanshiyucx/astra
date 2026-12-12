'use client'

import { useEffect } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { isUnauthorized } from '@/lib/api-client'
import { fetchProgress, uploadProgress } from '@/lib/progress/client'
import { progressStore, useProgressLoaded } from '@/lib/progress/local'
import { createProgressSync } from '@/lib/progress/sync'

/** Sync only after local hydration and while the shared token works. */
export function ProgressSync() {
  const { status } = useFavoritesContext()
  const loaded = useProgressLoaded()

  useEffect(() => {
    if (!loaded || status !== 'ready') return
    const sync = createProgressSync({
      fetchProgress,
      uploadProgress,
      isUnauthorized,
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
  }, [loaded, status])

  return null
}
