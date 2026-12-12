'use client'

import { useState, type KeyboardEvent } from 'react'
import { Card } from '@/components/stats/card'
import { cn } from '@/lib/cn'
import { localDay } from '@/lib/stats/model'
import {
  formatDuration,
  weekOffset,
  type YearSummary,
} from '@/lib/stats/summary'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
/** Minutes a day needs to reach each shade. */
const LEVELS = [
  { min: 0, className: 'bg-overlay', label: '0 分钟' },
  { min: 1, className: 'bg-accent/25', label: '1–14 分钟' },
  { min: 15, className: 'bg-accent/50', label: '15–29 分钟' },
  { min: 30, className: 'bg-accent/75', label: '30–59 分钟' },
  { min: 60, className: 'bg-accent', label: '60 分钟以上' },
]

function shade(ms: number): string {
  if (ms <= 0) {
    return LEVELS[0].className
  }
  const minutes = ms / 60000
  return (LEVELS.findLast((level) => minutes >= level.min) ?? LEVELS[1])
    .className
}

function describeDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const day = new Date(y, m - 1, d).getDay()
  return `${m} 月 ${d} 日 · 周${WEEKDAYS[day]}`
}

function describeDay({ ms, future }: { ms: number; future: boolean }) {
  return future
    ? '还没到这一天'
    : ms > 0
      ? `听了 ${formatDuration(ms)}`
      : '没有听力记录'
}

export function Heatmap({
  summary,
  today,
  title,
  meta,
}: {
  summary: YearSummary
  today: Date
  title: string
  meta: string
}) {
  const todayKey = localDay(today)
  const todayIndex = summary.days.findIndex((d) => d.date === todayKey)
  const lastPast = summary.days.findLastIndex((d) => !d.future)
  const [selected, setSelected] = useState(
    todayIndex >= 0 ? todayIndex : Math.max(lastPast, 0),
  )
  const offset = weekOffset(summary.year)
  const columns = Math.ceil((offset + summary.days.length) / 7)
  const template = { gridTemplateColumns: `repeat(${columns}, 12px)` }
  const months = Array.from({ length: 12 }, (_, m) => {
    const first = summary.days.findIndex(
      (d) => Number(d.date.slice(5, 7)) === m + 1,
    )
    return { label: `${m + 1}月`, column: Math.floor((offset + first) / 7) + 1 }
  })
  const day = summary.days[selected]

  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[
      e.key
    ]
    if (step === undefined) {
      return
    }
    e.preventDefault()
    const next = Math.min(Math.max(selected + step, 0), summary.days.length - 1)
    setSelected(next)
    e.currentTarget.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus()
  }

  return (
    <Card title={title} meta={<span className="font-mono">{meta}</span>}>
      <div className="mt-4.5 overflow-x-auto p-0.75 pb-1.5 [direction:rtl]">
        <div className="inline-flex min-w-full gap-2 [direction:ltr]">
          <div
            aria-hidden
            className="grid grid-rows-[16px_repeat(7,12px)] gap-y-0.75 text-[10px] leading-3 text-subtle"
          >
            <span />
            {['一', '', '三', '', '五', '', '日'].map((label, i) => (
              <span key={i}>{label}</span>
            ))}
          </div>
          <div className="flex flex-col gap-0.75">
            <div aria-hidden className="grid h-4 gap-x-0.75" style={template}>
              {months.map(({ label, column }) => (
                <span
                  key={label}
                  className="row-start-1 text-[10.5px] whitespace-nowrap text-subtle"
                  style={{ gridColumn: `${column} / span 3` }}
                >
                  {label}
                </span>
              ))}
            </div>
            <div
              role="group"
              aria-label="每天的听力时长，方向键切换日期"
              onKeyDown={move}
              className="grid grid-flow-col grid-rows-[repeat(7,12px)] gap-0.75"
              style={template}
            >
              {Array.from({ length: offset }, (_, i) => (
                <span key={`pad-${i}`} aria-hidden />
              ))}
              {summary.days.map((d, i) => (
                <button
                  key={d.date}
                  type="button"
                  data-day={i}
                  tabIndex={i === selected ? 0 : -1}
                  aria-label={`${describeDate(d.date)}，${describeDay(d)}`}
                  aria-pressed={i === selected}
                  title={`${describeDate(d.date)}，${describeDay(d)}`}
                  onClick={() => setSelected(i)}
                  onMouseEnter={() => setSelected(i)}
                  className={cn(
                    'size-3 rounded-[3px] outline-offset-1 transition-transform motion-safe:hover:scale-130',
                    d.future ? 'bg-overlay opacity-40' : shade(d.ms),
                    i === todayIndex
                      ? 'ring-2 ring-accent'
                      : i === selected && 'ring-2 ring-text',
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-[13px]">
          <b>{describeDate(day.date)}</b>
          <span className="text-subtle"> · {describeDay(day)}</span>
        </p>
        <div className="flex items-center gap-1 text-[11px] text-subtle">
          <span className="mr-1">少</span>
          {LEVELS.map((level) => (
            <span
              key={level.label}
              title={level.label}
              className={cn('size-3 rounded-[3px]', level.className)}
            />
          ))}
          <span className="ml-1">多</span>
          <span className="ml-2.5 font-mono">0 · 15 · 30 · 60+ 分钟</span>
        </div>
      </div>
    </Card>
  )
}
