'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Card } from '@/components/stats/card'
import { cn } from '@/lib/cn'
import type { LessonSummary } from '@/lib/stats/client'
import type { StatsData } from '@/lib/stats/model'
import { formatDuration } from '@/lib/stats/summary'

export type CatalogLesson = { id: string; number: string | null; title: string }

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
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const rows = catalog
    .filter((lesson) => data.lessons[lesson.id]?.ms)
    .map((lesson) => ({ ...lesson, ...data.lessons[lesson.id] }))
    .sort((a, b) => b.ms - a.ms)
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS)

  return (
    <Card title="课程投入" meta="全部时间 · 按听力时长排序">
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-subtle">
          还没有听力记录，打开一课开始播放吧。
        </p>
      ) : (
        <div className="-mx-2 mt-3.5 overflow-x-auto">
          <table className="w-full min-w-140 border-separate border-spacing-0 text-left">
            <thead>
              <tr className="text-xs text-subtle">
                <Th className="w-[46%]">课程</Th>
                <Th className="w-[26%]">听过的句子</Th>
                <Th className="w-[12%] text-right">完整听完</Th>
                <Th className="w-[16%] text-right">时长</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const summary = byId.get(row.id)
                const share =
                  summary && summary.sentences > 0
                    ? summary.heard / summary.sentences
                    : null
                return (
                  <tr key={row.id} className="group/row">
                    <th
                      scope="row"
                      className="border-b border-highlight-med px-2 py-3 font-normal group-last/row:border-0"
                    >
                      <Link
                        href={`/lessons/${row.id}` as Route}
                        className="flex items-baseline gap-2.5 hover:text-accent"
                      >
                        <span className="font-mono text-[11.5px] text-subtle">
                          {row.number}
                        </span>
                        <span lang="en" className="text-sm">
                          {row.title}
                        </span>
                      </Link>
                    </th>
                    <Td>
                      {share === null ? (
                        <span
                          className="text-subtle"
                          title="下次打开统计页时计算"
                        >
                          –
                        </span>
                      ) : (
                        <div className="flex items-center gap-2.5">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-highlight-med">
                            <span
                              className={cn(
                                'block h-full rounded-full',
                                share >= 1 ? 'bg-pine' : 'bg-accent',
                              )}
                              style={{ width: `${share * 100}%` }}
                            />
                          </span>
                          <span className="w-9 text-right font-mono text-xs">
                            {Math.round(share * 100)}%
                          </span>
                        </div>
                      )}
                    </Td>
                    <Td className="text-right font-mono text-[13px]">
                      {row.passes > 0 ? (
                        `${row.passes} 遍`
                      ) : (
                        <span className="text-subtle">–</span>
                      )}
                    </Td>
                    <Td className="text-right font-mono text-[13px] whitespace-nowrap">
                      {formatDuration(row.ms)}
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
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

function Th({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <th
      scope="col"
      className={cn(
        'border-b border-highlight-med px-2 pt-1 pb-3 font-normal',
        className,
      )}
    >
      {children}
    </th>
  )
}

function Td({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <td
      className={cn(
        'border-b border-highlight-med px-2 py-3 group-last/row:border-0',
        className,
      )}
    >
      {children}
    </td>
  )
}
