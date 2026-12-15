'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Card } from '@/components/stats/card'
import { percent } from '@/lib/dom'
import { count } from '@/lib/plural'
import { lessonHref } from '@/lib/routes'
import type { StatsData } from '@/lib/stats/model'
import { formatDuration } from '@/lib/stats/summary'

type CatalogLesson = { id: string; number: string | null; title: string }

const COLLAPSED_LESSONS = 10

/**
 * Lessons by listening time, ranked left to right when in two columns. The line
 * under each one shows its time relative to the longest.
 */
export function LessonList({
  catalog,
  data,
}: {
  catalog: CatalogLesson[]
  data: StatsData
}) {
  const [expanded, setExpanded] = useState(false)
  const rows = catalog
    .map((lesson) => ({ ...lesson, ms: data.lessons[lesson.id]?.ms ?? 0 }))
    .filter(({ ms }) => ms > 0)
    .sort((a, b) => b.ms - a.ms)
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_LESSONS)
  return (
    <Card
      title="Lessons"
      meta={
        <>
          All time
          {rows.length > 0 && (
            <span className="ml-1">· {count(rows.length, 'lesson')}</span>
          )}
        </>
      }
    >
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-subtle">
          Nothing heard yet.{' '}
          {catalog[0] && (
            <Link
              className="text-accent hover:underline"
              href={lessonHref(catalog[0].id)}
            >
              Start the first lesson →
            </Link>
          )}
        </p>
      ) : (
        <ol className="mt-3 grid grid-cols-1 gap-x-10 @2xl:grid-cols-2">
          {shown.map(({ id, number, title, ms }) => (
            <li key={id} className="min-w-0">
              <Link
                href={lessonHref(id)}
                className="-mx-2 flex h-9 items-center gap-4 rounded-lg px-2 transition-colors hover:bg-overlay/60"
              >
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span className="shrink-0 font-mono text-2xs text-subtle">
                    {number}
                  </span>
                  <span title={title} className="truncate text-sm">
                    {title}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xs @2xl:text-sm">
                  {formatDuration(ms)}
                </span>
              </Link>
              <span
                aria-hidden
                className="block h-0.5 rounded-full bg-highlight-med"
              >
                <span
                  className="block h-full rounded-full bg-accent transition-[width] duration-300"
                  style={{ width: percent(ms / rows[0].ms) }}
                />
              </span>
            </li>
          ))}
        </ol>
      )}
      {rows.length > COLLAPSED_LESSONS && (
        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="h-10 rounded-full px-4 text-sm text-subtle transition-colors hover:bg-overlay hover:text-text"
          >
            {expanded ? 'Show less' : `Show all ${rows.length} lessons`}
          </button>
        </div>
      )}
    </Card>
  )
}
