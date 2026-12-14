'use client'

import { ArrowRightRegular } from '@mingcute/react/core-regular/arrow-right'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useCatalog } from '@/components/shell/catalog'
import { Spinner } from '@/components/ui/spinner'
import { useProgress, useProgressLoaded } from '@/lib/progress/local'
import { lessonHref } from '@/lib/routes'
import { formatTime } from '@/lib/timeline'

// Stop waiting on a slow network and fall back to this device's progress.
const SYNC_WAIT_MS = 2500

/** Resumes the last lesson after sync, or offers the first lesson to a new reader. */
export function HomeStart() {
  const lessons = useCatalog()
  const router = useRouter()
  const loaded = useProgressLoaded()
  const lesson = useProgress((s) => s.lesson?.id ?? null)
  const remoteChecked = useProgress((s) => s.remoteChecked)

  const [timedOut, setTimedOut] = useState(false)

  // Opening a lesson makes it the newest, so resuming from stale local
  // progress before the server answers would overwrite other devices.
  const settled = timedOut || remoteChecked
  const resumeTo =
    loaded && lesson && lessons.some((l) => l.id === lesson) ? lesson : null

  useEffect(() => {
    if (settled) return
    const timer = window.setTimeout(() => setTimedOut(true), SYNC_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [settled])

  useEffect(() => {
    if (settled && resumeTo) {
      router.replace(lessonHref(resumeTo))
    }
  }, [settled, resumeTo, router])

  const first = lessons[0]
  if (!first) {
    return <p className="mt-10 text-sm text-subtle">No lessons yet</p>
  }

  return (
    <div className="mt-10 flex min-h-19 flex-col items-center">
      {!loaded || !settled || resumeTo ? (
        <p
          role="status"
          className="home-wait flex h-11 items-center gap-2 text-xs text-subtle"
        >
          <Spinner className="text-accent" />
          {resumeTo ? 'Opening your last lesson' : 'Syncing your progress'}
        </p>
      ) : (
        <div className="home-cta flex flex-col items-center">
          <Link
            href={lessonHref(first.id)}
            className="group inline-flex items-center gap-3 rounded-full bg-text px-6 py-3 text-sm font-bold text-surface shadow-card transition hover:bg-accent motion-safe:active:scale-95"
          >
            Start the first lesson
            <ArrowRightRegular
              size={16}
              aria-hidden
              className="transition-transform motion-safe:group-hover:translate-x-1"
            />
          </Link>
          <p className="mt-4 text-xs text-subtle">
            <span>{first.title}</span> ·{' '}
            <span className="font-mono">
              {formatTime(first.duration / 1000)}
            </span>
          </p>
        </div>
      )}
    </div>
  )
}
