'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { isNotConfigured, isUnauthorized } from '@/lib/api-client'
import { listen } from '@/lib/dom'
import { isLessonPath } from '@/lib/paths'
import { fetchProgress, uploadProgress } from '@/lib/progress/client'
import { progressStore, useProgressLoaded } from '@/lib/progress/local'
import { createProgressSync } from '@/lib/progress/sync'

export function ProgressSync() {
  const loaded = useProgressLoaded()
  const pathname = usePathname()
  const session = useRef<ReturnType<typeof createProgressSync> | null>(null)

  // The initial refresh covers a direct visit. Client navigation keeps this session alive.
  useEffect(() => {
    if (isLessonPath(pathname)) void session.current?.refresh()
  }, [pathname])

  useEffect(() => {
    if (!loaded) return
    const sync = createProgressSync({
      fetchProgress,
      uploadProgress,
      shouldStop: (error) => isUnauthorized(error) || isNotConfigured(error),
    })
    session.current = sync
    const ac = new AbortController()
    // The home page waits for this before resuming the last lesson.
    void sync.refresh().finally(() => {
      if (!ac.signal.aborted) progressStore.setState({ remoteChecked: true })
    })
    listen(
      document,
      {
        visibilitychange: () =>
          void sync.refresh(document.visibilityState === 'hidden'),
      },
      ac.signal,
    )
    listen(window, { online: () => void sync.refresh() }, ac.signal)
    return () => {
      ac.abort()
      session.current = null
      sync.stop()
      progressStore.setState({ remoteChecked: false })
    }
  }, [loaded])

  return null
}
