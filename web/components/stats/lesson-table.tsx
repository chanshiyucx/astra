'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Card } from '@/components/stats/card'
import { cn } from '@/lib/cn'
import { count } from '@/lib/plural'
import { lessonHref } from '@/lib/routes'
import type { LessonSummary } from '@/lib/stats/client'
import type { StatsData } from '@/lib/stats/model'
import { formatDuration } from '@/lib/stats/summary'

export type CatalogLesson = { id: string; number: string | null; title: string }

const SORTS = { ms: 'Time', share: 'Heard', passes: 'Full plays' }
type Sort = keyof typeof SORTS
const COLUMNS = ['share', 'passes', 'ms'] as const
const COLLAPSED_ROWS = 6

export function LessonTable({
  catalog,
  data,
  summaries,
}: {
  catalog: CatalogLesson[]
  data: StatsData
  summaries: LessonSummary[]
}) {
  const [expanded, setExpanded] = useState(false)
  const [sort, setSort] = useState<Sort>('ms')
  const [ascending, setAscending] = useState(false)
  const rows = useMemo(() => {
    const byId = new Map(summaries.map((s) => [s.id, s]))
    return catalog
      .filter((lesson) => data.lessons[lesson.id]?.ms)
      .map((lesson) => {
        const summary = byId.get(lesson.id)
        const share = summary?.sentences
          ? summary.heard / summary.sentences
          : null
        return { ...lesson, ...data.lessons[lesson.id], summary, share }
      })
      .sort((a, b) => {
        const x = a[sort]
        const y = b[sort]
        // Rows still counting their sentences go last either way.
        if (x === null || y === null) {
          return Number(x === null) - Number(y === null)
        }
        return (ascending ? x - y : y - x) || b.ms - a.ms
      })
  }, [catalog, data.lessons, summaries, sort, ascending])
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS)
  const changeSort = (key: Sort) => {
    setAscending(key === sort && !ascending)
    setSort(key)
  }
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
        <>
          <div className="mt-3 flex items-center justify-between text-xs text-subtle @xl:hidden">
            <label className="flex items-center gap-2">
              Sort by
              <select
                className="rounded-lg bg-overlay px-2.5 py-1.5 text-text transition-colors hover:bg-highlight-med/60"
                value={sort}
                onChange={(e) => changeSort(e.target.value as Sort)}
              >
                {Object.entries(SORTS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="h-9 rounded-lg px-2.5 transition-colors hover:bg-overlay hover:text-text"
              onClick={() => setAscending(!ascending)}
            >
              {ascending ? 'Ascending ↑' : 'Descending ↓'}
            </button>
          </div>
          <table className="mt-2 block w-full text-left @xl:table @xl:table-fixed">
            <thead className="hidden @xl:table-header-group">
              <tr className="border-b border-highlight-med text-xs text-subtle">
                <th scope="col" className="w-5/12 pl-2 font-normal">
                  Lesson
                </th>
                {COLUMNS.map((key) => (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={
                      sort !== key
                        ? 'none'
                        : ascending
                          ? 'ascending'
                          : 'descending'
                    }
                    className={cn(
                      'text-right font-normal last:pr-2',
                      key === 'share' ? 'w-1/4 text-left' : 'w-1/6',
                    )}
                  >
                    <button
                      type="button"
                      className={cn(
                        'h-10 whitespace-nowrap transition-colors hover:text-accent',
                        sort === key && 'text-text',
                      )}
                      onClick={() => changeSort(key)}
                    >
                      {SORTS[key]}
                      <span aria-hidden className="ml-1 text-accent">
                        {sort === key ? (ascending ? '↑' : '↓') : ''}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block divide-y divide-highlight-med/70 @xl:table-row-group">
              {shown.map((row) => {
                const detail = row.summary
                  ? `Heard ${row.summary.heard} of ${count(row.summary.sentences, 'sentence')}`
                  : undefined
                const complete = row.share !== null && row.share >= 1
                return (
                  <tr
                    key={row.id}
                    className="relative -mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-xl px-2 py-3 transition-colors focus-within:bg-overlay/60 hover:bg-overlay/60 @xl:mx-0 @xl:table-row @xl:rounded-none @xl:px-0"
                  >
                    <th
                      scope="row"
                      className="pr-1 font-normal @xl:py-2.5 @xl:pr-4 @xl:pl-2"
                    >
                      <Link
                        aria-describedby={
                          row.share !== null ? `heard-${row.id}` : undefined
                        }
                        href={lessonHref(row.id)}
                        className="flex items-baseline gap-2 after:absolute after:inset-0"
                      >
                        <span className="font-mono text-2xs text-subtle">
                          {row.number}
                        </span>
                        <span className="text-sm text-pretty">{row.title}</span>
                      </Link>
                    </th>
                    <td className="col-start-1 row-start-2 text-xs">
                      {row.share === null ? (
                        <span className="text-subtle">Counting…</span>
                      ) : (
                        <div className="pointer-events-none relative">
                          <div className="flex items-center gap-2">
                            <Link
                              href={lessonHref(row.id)}
                              tabIndex={-1}
                              aria-label={`${row.title} · ${detail}`}
                              className="group/progress pointer-events-auto relative h-1.5 flex-1 rounded-full bg-highlight-med @xl:before:absolute @xl:before:inset-x-0 @xl:before:-inset-y-2.5"
                            >
                              <span
                                className={cn(
                                  'block h-full rounded-full transition-[width] duration-300',
                                  complete ? 'bg-pine' : 'bg-accent',
                                )}
                                style={{ width: `${row.share * 100}%` }}
                              />
                              <span
                                id={`heard-${row.id}`}
                                role="tooltip"
                                className="stats-tip bottom-full left-1/2 mb-2 hidden @xl:group-hover/progress:block"
                              >
                                {detail}
                              </span>
                            </Link>
                            <span className="min-w-8 text-right font-mono">
                              {complete
                                ? 100
                                : Math.min(99, Math.round(row.share * 100))}
                              %
                            </span>
                          </div>
                          <span className="mt-1 block text-2xs text-subtle @xl:hidden">
                            {detail}
                          </span>
                        </div>
                      )}
                    </td>
                    <td
                      className={cn(
                        'col-start-2 row-start-2 text-right font-mono text-xs whitespace-nowrap',
                        row.passes ? 'text-pine' : 'text-subtle',
                      )}
                    >
                      {row.passes > 0 ? (
                        `✓ ${row.passes}×`
                      ) : (
                        <>
                          <span className="font-sans text-2xs @xl:hidden">
                            Full plays{' '}
                          </span>
                          0×
                        </>
                      )}
                    </td>
                    <td className="col-start-2 row-start-1 text-right font-mono text-xs whitespace-nowrap @xl:pr-2 @xl:text-sm">
                      {formatDuration(row.ms)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}
      {rows.length > COLLAPSED_ROWS && (
        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="h-10 rounded-full px-4 text-sm text-subtle transition-colors hover:bg-overlay hover:text-text"
          >
            {expanded ? 'Show less' : `Show all ${rows.length} lessons`}
          </button>
        </div>
      )}
    </Card>
  )
}
