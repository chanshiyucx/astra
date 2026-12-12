'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { useProgress, useProgressLoaded } from '@/lib/progress/local'

// Stop waiting on a slow network and fall back to this device's progress.
const SYNC_WAIT_MS = 2500

export function ResumeLesson({ lessons }: { lessons: string[] }) {
  const router = useRouter()
  const loaded = useProgressLoaded()
  const lesson = useProgress((s) => s.lesson?.id ?? null)
  const remoteChecked = useProgress((s) => s.remoteChecked)
  const { status } = useFavoritesContext()
  const [timedOut, setTimedOut] = useState(false)

  // Opening a lesson makes it the newest, so resuming from stale local
  // progress before the server answers would overwrite other devices.
  const settled =
    timedOut || (status === 'ready' ? remoteChecked : status !== 'loading')

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), SYNC_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (loaded && settled && lesson && lessons.includes(lesson)) {
      router.replace(`/lessons/${lesson}` as Route)
    }
  }, [loaded, settled, lesson, lessons, router])

  return null
}
