'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Card } from '@/components/stats/card'
import { cn } from '@/lib/cn'
import type { LessonSummary } from '@/lib/stats/client'
import type { StatsData } from '@/lib/stats/model'
import { formatDuration } from '@/lib/stats/summary'

export type CatalogLesson = { id: string; number: string | null; title: string }

const sorts = { ms: '时长', share: '听过的句子', passes: '完整听完' }
type Sort = keyof typeof sorts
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
        const x = a[sort],
          y = b[sort]
        if (x === null || y === null)
          return Number(x === null) - Number(y === null)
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
      title="课程投入"
      meta={
        <>
          全部时间
          {rows.length > 0 && <span className="ml-1">· {rows.length} 课</span>}
        </>
      }
    >
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-subtle">
          还没有听力记录。
          {catalog[0] && (
            <Link
              className="text-accent hover:underline"
              href={`/lessons/${catalog[0].id}` as Route}
            >
              从第一课开始 →
            </Link>
          )}
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between text-xs text-subtle @min-[590px]:hidden">
            <label>
              排序
              <select
                className="ml-1 rounded-md bg-overlay px-2 py-1.5 text-text"
                value={sort}
                onChange={(e) => changeSort(e.target.value as Sort)}
              >
                {Object.entries(sorts).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="h-9 px-1 hover:text-text"
              onClick={() => setAscending(!ascending)}
            >
              {ascending ? '升序 ↑' : '降序 ↓'}
            </button>
          </div>
          <table className="mt-2 block w-full text-left @min-[590px]:table @min-[590px]:table-fixed">
            <thead className="hidden @min-[590px]:table-header-group">
              <tr className="border-b border-highlight-med text-xs text-subtle">
                <th scope="col" className="w-[41%] font-normal">
                  课程
                </th>
                {(['share', 'passes', 'ms'] as const).map((key) => (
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
                      'text-right font-normal',
                      key === 'share' ? 'w-[24%] text-left' : 'w-[17.5%]',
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
                      {sorts[key]}
                      <span aria-hidden className="ml-1 text-accent">
                        {sort === key ? (ascending ? '↑' : '↓') : ''}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block divide-y divide-highlight-med/70 @min-[590px]:table-row-group">
              {shown.map((row) => {
                const detail = row.summary
                  ? `听过 ${row.summary.heard} / ${row.summary.sentences} 句`
                  : undefined
                const complete = row.share !== null && row.share >= 1
                return (
                  <tr
                    key={row.id}
                    className="group/row relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3 transition-[background-color] focus-within:bg-overlay/60 hover:bg-overlay/60 @min-[590px]:table-row"
                  >
                    <th
                      scope="row"
                      className="pr-1 font-normal @min-[590px]:py-2.5 @min-[590px]:pr-4"
                    >
                      <Link
                        aria-describedby={
                          row.share !== null ? `heard-${row.id}` : undefined
                        }
                        href={`/lessons/${row.id}` as Route}
                        className="flex items-baseline gap-2 group-hover/row:text-accent after:absolute after:inset-0"
                      >
                        <span className="font-mono text-[11px] text-subtle">
                          {row.number}
                        </span>
                        <span lang="en" className="text-sm text-pretty">
                          {row.title}
                        </span>
                      </Link>
                    </th>
                    <td className="col-start-1 row-start-2 text-xs">
                      {row.share === null ? (
                        <span className="text-subtle">待统计</span>
                      ) : (
                        <div className="pointer-events-none relative">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/lessons/${row.id}` as Route}
                              tabIndex={-1}
                              aria-label={`${row.title} · ${detail}`}
                              className="group/progress pointer-events-auto relative h-1.5 flex-1 rounded-full bg-highlight-med @min-[590px]:before:absolute @min-[590px]:before:inset-x-0 @min-[590px]:before:-inset-y-2.5"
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
                                className="stats-tip bottom-full left-1/2 mb-2 hidden @min-[590px]:group-hover/progress:block"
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
                          <span className="mt-1 block text-[11px] text-subtle @min-[590px]:hidden">
                            {detail}
                          </span>
                        </div>
                      )}
                    </td>
                    <td
                      className={cn(
                        'col-start-2 row-start-2 text-right text-xs whitespace-nowrap',
                        row.passes ? 'text-pine' : 'text-subtle',
                      )}
                    >
                      {row.passes > 0 ? (
                        `✓ ${row.passes} 遍`
                      ) : (
                        <>
                          <span className="text-[11px] @min-[590px]:hidden">
                            完整听完{' '}
                          </span>
                          0 遍
                        </>
                      )}
                    </td>
                    <td className="col-start-2 row-start-1 text-right font-mono text-xs whitespace-nowrap @min-[590px]:text-[13px]">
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
            className="h-10 rounded-full px-4 text-[13px] text-subtle hover:bg-overlay hover:text-text"
          >
            {expanded ? '收起' : `查看全部 ${rows.length} 课`}
          </button>
        </div>
      )}
    </Card>
  )
}
