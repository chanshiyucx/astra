'use client'

import { useState, type KeyboardEvent, type RefObject } from 'react'
import { Card } from '@/components/stats/card'
import { FloatingTip } from '@/components/ui/floating-tip'
import { cn } from '@/lib/cn'
import { count } from '@/lib/plural'
import { localDay } from '@/lib/stats/model'
import {
  formatDay,
  formatDuration,
  monthName,
  monthOf,
  weekOffset,
  type YearSummary,
} from '@/lib/stats/summary'
import { dayCell, useHeatmapScroll } from './use-heatmap-scroll'

/** Minutes a day needs to reach each shade. */
const LEVELS = [
  { min: 0, className: 'bg-highlight-med/60', label: 'No listening' },
  { min: 0, className: 'bg-accent/30', label: 'Under 15 min' },
  { min: 15, className: 'bg-accent/50', label: '15–29 min' },
  { min: 30, className: 'bg-accent/75', label: '30–59 min' },
  { min: 60, className: 'bg-accent', label: '1 hr or more' },
]

function shade(ms: number): string {
  if (ms <= 0) {
    return LEVELS[0].className
  }
  const minutes = ms / 60000
  return (LEVELS.findLast((level) => minutes >= level.min) ?? LEVELS[1])
    .className
}

const WEEKDAYS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
const KEY_STEP: Partial<Record<string, number>> = {
  ArrowUp: -1,
  ArrowDown: 1,
  ArrowLeft: -7,
  ArrowRight: 7,
}

function firstDayByMonth(days: YearSummary['days']): number[] {
  const first = Array<number>(12).fill(-1)
  for (let i = 0; i < days.length; i++) {
    const m = monthOf(days[i].date)
    if (first[m] === -1) first[m] = i
  }
  return first
}

function describeDay({ ms, future }: { ms: number; future: boolean }) {
  return future
    ? 'Not yet'
    : ms > 0
      ? `Listened ${formatDuration(ms)}`
      : 'No listening'
}

function describeMonth(summary: YearSummary, month: number) {
  const active = summary.days.reduce(
    (n, d) => n + (monthOf(d.date) === month && d.ms > 0 ? 1 : 0),
    0,
  )
  return `${monthName(month, 'long')} · ${count(active, 'day')} · ${formatDuration(summary.months[month])}`
}

function useDaySelection(
  days: YearSummary['days'],
  today: Date,
  month: number | null,
) {
  const todayKey = localDay(today)
  const todayIndex = days.findIndex((d) => d.date === todayKey)
  const lastPast = days.findLastIndex((d) => !d.future)
  const initial = todayIndex >= 0 ? todayIndex : Math.max(lastPast, 0)
  const [pinState, setPinState] = useState<{
    month: number | null
    day: number
  } | null>(null)
  const pinned = pinState?.month === month ? pinState.day : null
  const pin = (day: number | null) =>
    setPinState(day === null ? null : { month, day })
  const monthStarts = firstDayByMonth(days)
  const firstInMonth = month === null ? initial : monthStarts[month]
  const selected = pinned ?? firstInMonth
  return {
    month,
    todayIndex,
    initial,
    pinned,
    pin,
    monthStarts,
    firstInMonth,
    selected,
  }
}

export function Heatmap({
  summary,
  month,
  onMonth,
  today,
  title,
  meta,
}: {
  month: number | null
  onMonth: (month: number | null) => void
  summary: YearSummary
  today: Date
  title: string
  meta: string
}) {
  const [hover, setHover] = useState<DayHover | null>(null)
  const selection = useDaySelection(summary.days, today, month)
  const { todayIndex, initial, pinned, pin, firstInMonth, selected } = selection
  const { card, scroller, edges, scrollHome } = useHeatmapScroll({
    initial,
    month,
    firstInMonth,
    pinned,
    onScroll: () => setHover(null),
  })
  const reset = () => {
    pin(null)
    setHover(null)
    onMonth(null)
    scrollHome()
  }
  const day = summary.days[selected]
  const label = month === null ? meta : describeMonth(summary, month)
  const tip = hover && summary.days[hover.i]

  return (
    <Card title={title} meta={<span className="font-mono">{label}</span>}>
      <div
        ref={card}
        className="relative mt-4 flex scroll-mt-20 gap-2 pt-1 [--cell:--spacing(3)] @3xl:[--cell:--spacing(2.5)]"
      >
        <div
          aria-hidden
          className="grid grid-rows-[1rem_repeat(7,1fr)] items-center gap-y-0.75 pb-1.5 text-3xs/none text-subtle"
        >
          <span />
          {WEEKDAYS.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <div
          ref={scroller}
          className={cn(
            'relative min-w-0 flex-1 scrollbar-none overflow-x-auto overscroll-x-contain px-1 pb-1.5',
            edges.left && 'mask-l-from-[calc(100%-1rem)]',
            edges.right && 'mask-r-from-[calc(100%-1rem)]',
          )}
        >
          <HeatmapGrid
            summary={summary}
            selection={selection}
            reset={reset}
            card={card}
            setHover={setHover}
          />
        </div>
        {tip && (
          <FloatingTip
            left={`${hover.x}px`}
            inset={105}
            bottom={`calc(100% - ${hover.y}px + 6px)`}
          >
            {formatDay(tip.date)} · {describeDay(tip)}
          </FloatingTip>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-h-7 flex-wrap items-center gap-x-2 text-xs">
          <p aria-live="polite">
            {month !== null && pinned === null ? (
              <b>{monthName(month, 'long')}</b>
            ) : (
              <>
                <b>{selected === todayIndex ? 'Today' : formatDay(day.date)}</b>
                <span className="text-subtle"> · {describeDay(day)}</span>
              </>
            )}
          </p>
          {(pinned !== null || month !== null || edges.away) && (
            <button
              type="button"
              className="rounded-md px-1.5 py-1 text-accent hover:bg-accent/10"
              onClick={reset}
            >
              {todayIndex >= 0 ? 'Back to today' : 'Reset'}
            </button>
          )}
        </div>
        <HeatmapLegend />
      </div>
    </Card>
  )
}

type DayHover = { i: number; x: number; y: number }

function HeatmapGrid({
  summary,
  selection,
  reset,
  card,
  setHover,
}: {
  summary: YearSummary
  selection: ReturnType<typeof useDaySelection>
  reset: () => void
  card: RefObject<HTMLDivElement | null>
  setHover: (hover: DayHover | null) => void
}) {
  const { monthStarts, month, pinned, selected, todayIndex, pin } = selection
  const offset = weekOffset(summary.year)
  const columns = Math.ceil((offset + summary.days.length) / 7)
  const template = {
    gridTemplateColumns: `repeat(${columns}, minmax(var(--cell), 1fr))`,
  }
  const months = monthStarts.map((first, m) => ({
    label: monthName(m),
    column: Math.floor((offset + first) / 7) + 1,
  }))
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      reset()
      return
    }
    const step = KEY_STEP[e.key]
    if (step === undefined) return
    e.preventDefault()
    const current = Number((e.target as HTMLElement).dataset.day ?? selected)
    const next = Math.min(Math.max(current + step, 0), summary.days.length - 1)
    setHover(null)
    pin(next)
    dayCell(e.currentTarget, next)?.focus()
  }

  return (
    <div className="flex w-full min-w-max flex-col gap-0.75">
      <div aria-hidden className="grid h-4 gap-x-0.75" style={template}>
        {months.map(({ label, column }) => (
          <span
            key={label}
            className="row-start-1 text-3xs whitespace-nowrap text-subtle"
            style={{ gridColumn: `${column} / span 3` }}
          >
            {label}
          </span>
        ))}
      </div>
      <div
        role="group"
        aria-label="Listening each day. Arrow keys move between days."
        onKeyDown={move}
        onPointerLeave={() => setHover(null)}
        className="grid grid-flow-col grid-rows-7 gap-0.75"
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
            aria-label={`${formatDay(d.date)}: ${describeDay(d)}`}
            aria-pressed={i === pinned}
            aria-current={i === todayIndex ? 'date' : undefined}
            onClick={() => {
              pin(i === pinned ? null : i)
              setHover(null)
            }}
            onPointerEnter={(e) => {
              if (e.pointerType === 'touch') return
              const rect = e.currentTarget.getBoundingClientRect()
              const box = card.current?.getBoundingClientRect()
              if (!box) return
              setHover({
                i,
                x: rect.left - box.left + rect.width / 2,
                y: rect.top - box.top,
              })
            }}
            className={cn(
              'aspect-square w-full rounded-xs transition-[background-color,opacity,filter] duration-150 hover:brightness-90 focus-visible:-outline-offset-2 focus-visible:outline-text dark:hover:brightness-125',
              d.future
                ? 'inset-ring-1 inset-ring-highlight-med/60'
                : shade(d.ms),
              month !== null &&
                i !== pinned &&
                monthOf(d.date) !== month &&
                'opacity-40',
              i === todayIndex
                ? 'ring-1 inset-ring-1 ring-accent inset-ring-accent'
                : i === pinned &&
                    'ring-1 inset-ring-1 ring-text inset-ring-text',
            )}
          />
        ))}
      </div>
    </div>
  )
}

function HeatmapLegend() {
  const [legend, setLegend] = useState<string | null>(null)
  return (
    <div
      className="relative flex items-center text-2xs text-subtle"
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') setLegend(null)
      }}
    >
      <span className="mr-1">Less</span>
      {LEVELS.map((level) => (
        <button
          type="button"
          key={level.label}
          aria-label={level.label}
          className="grid h-7 w-5 place-items-center rounded-sm pointer-coarse:w-7"
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') setLegend(level.label)
          }}
          onFocus={() => setLegend(level.label)}
          onBlur={() => setLegend(null)}
          onClick={(event) => {
            // Touch can focus before click. Safari may skip focus entirely.
            event.currentTarget.focus({ preventScroll: true })
            setLegend(level.label)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setLegend(null)
          }}
        >
          <span className={cn('size-3 rounded-xs', level.className)} />
        </button>
      ))}
      <span className="ml-1">More</span>
      {legend && (
        <FloatingTip className="bottom-full left-1/2 mb-1.5">
          {legend}
        </FloatingTip>
      )}
    </div>
  )
}
