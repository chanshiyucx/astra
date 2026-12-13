'use client'

import { ArrowRightRegular } from '@mingcute/react/core-regular/arrow-right'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useProgress, useProgressLoaded } from '@/lib/progress/local'
import { formatTime } from '@/lib/timeline'

export type HomeLesson = { id: string; title: string; duration: number }

// Stop waiting on a slow network and fall back to this device's progress.
const SYNC_WAIT_MS = 2500

/**
 * Resumes the last lesson, or offers the first one to a new reader. Until the
 * choice is known it shows a quiet status in the button's place, so a returning
 * reader never sees, or taps, "start the first lesson" on the way back in.
 */
export function HomeStart({ lessons }: { lessons: HomeLesson[] }) {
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
    const timer = setTimeout(() => setTimedOut(true), SYNC_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (settled && resumeTo) {
      router.replace(`/lessons/${resumeTo}` as Route)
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
          <span
            aria-hidden
            className="size-3 rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin"
          />
          {resumeTo ? 'Opening your last lesson' : 'Syncing your progress'}
        </p>
      ) : (
        <div className="home-cta flex flex-col items-center">
          <Link
            href={`/lessons/${first.id}` as Route}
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
