'use client'

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { Card } from '@/components/stats/card'
import { cn } from '@/lib/cn'
import { insetLeft, listen, scrollBehavior } from '@/lib/dom'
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

// A chosen month starts this far in, showing the end of the one before.
const MONTH_INSET = 24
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

const dayCell = (scroller: HTMLElement, i: number) =>
  scroller.querySelector<HTMLElement>(`[data-day="${i}"]`)

function scrollToDay(scroller: HTMLElement, i: number, monthStart: boolean) {
  const cell = dayCell(scroller, i)
  if (!cell) return
  const inset = monthStart ? MONTH_INSET : scroller.clientWidth / 2
  scroller.scrollTo({
    left: Math.max(0, cell.offsetLeft - inset),
    behavior: scrollBehavior(),
  })
}

function describeDay({ ms, future }: { ms: number; future: boolean }) {
  return future
    ? 'Not yet'
    : ms > 0
      ? `Listened ${formatDuration(ms)}`
      : 'No listening'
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
  const todayKey = localDay(today)
  const todayIndex = summary.days.findIndex((d) => d.date === todayKey)
  const lastPast = summary.days.findLastIndex((d) => !d.future)
  const initial = todayIndex >= 0 ? todayIndex : Math.max(lastPast, 0)
  const [pinState, setPinState] = useState<{
    month: number | null
    day: number
  } | null>(null)
  const pinned = pinState?.month === month ? pinState.day : null
  const pin = (day: number | null) =>
    setPinState(day === null ? null : { month, day })
  const [hover, setHover] = useState<{
    i: number
    x: number
    y: number
  } | null>(null)
  const [edges, setEdges] = useState({ left: false, right: false, away: false })
  const scroller = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const prevMonth = useRef(month)
  const monthStarts = firstDayByMonth(summary.days)
  const firstInMonth = month === null ? initial : monthStarts[month]
  const selected = pinned ?? firstInMonth
  const centerDay = useEffectEvent((el: HTMLDivElement) => {
    const cell = dayCell(el, selected)
    if (cell) {
      el.scrollLeft =
        cell.offsetLeft -
        (month !== null && pinned === null ? MONTH_INSET : el.clientWidth / 2)
    }
  })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const home = dayCell(el, initial)
    const update = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollWidth - el.scrollLeft - el.clientWidth > 1
      const x = (home?.offsetLeft ?? 0) - el.scrollLeft
      const away = x < 0 || x + 12 > el.clientWidth
      setEdges((prev) =>
        prev.left === left && prev.right === right && prev.away === away
          ? prev
          : { left, right, away },
      )
    }
    const observer = new ResizeObserver(() => {
      if (scroller.current !== el) return
      centerDay(el)
      update()
    })
    const ac = new AbortController()
    observer.observe(el)
    listen(
      el,
      {
        scroll: () => {
          setHover(null)
          update()
        },
      },
      ac.signal,
      { passive: true },
    )
    return () => {
      ac.abort()
      observer.disconnect()
    }
  }, [initial])
  useEffect(() => {
    if (prevMonth.current === month) return
    prevMonth.current = month
    if (scroller.current) {
      scrollToDay(scroller.current, firstInMonth, month !== null)
    }
    if (month !== null) {
      card.current?.scrollIntoView({
        block: 'nearest',
        behavior: scrollBehavior(),
      })
    }
  }, [month, firstInMonth])
  const reset = () => {
    pin(null)
    setHover(null)
    onMonth(null)
    if (scroller.current) {
      scrollToDay(scroller.current, initial, false)
    }
  }
  const offset = weekOffset(summary.year)
  const columns = Math.ceil((offset + summary.days.length) / 7)
  const template = {
    gridTemplateColumns: `repeat(${columns}, minmax(var(--cell), 1fr))`,
  }
  const months = monthStarts.map((first, m) => ({
    label: monthName(m),
    column: Math.floor((offset + first) / 7) + 1,
  }))
  const day = summary.days[selected]
  const monthActiveDays =
    month === null
      ? 0
      : summary.days.reduce(
          (n, d) => n + (monthOf(d.date) === month && d.ms > 0 ? 1 : 0),
          0,
        )
  const monthLabel =
    month === null
      ? null
      : `${monthName(month, 'long')} · ${count(monthActiveDays, 'day')} · ${formatDuration(summary.months[month])}`
  const tip = hover && summary.days[hover.i]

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
    <Card
      title={title}
      meta={<span className="font-mono">{monthLabel ?? meta}</span>}
    >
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
              onMouseLeave={() => setHover(null)}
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
        </div>
        {tip && (
          <span
            className="stats-tip"
            style={{
              left: insetLeft(`${hover.x}px`, 105),
              bottom: `calc(100% - ${hover.y}px + 6px)`,
            }}
          >
            {formatDay(tip.date)} · {describeDay(tip)}
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-h-7 flex-wrap items-center gap-x-2 text-xs">
          <p aria-live="polite">
            {month !== null && pinned === null ? (
              <b>{monthName(month, 'long')}</b>
            ) : (
              <>
                <b>{day.date === todayKey ? 'Today' : formatDay(day.date)}</b>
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

function HeatmapLegend() {
  const [legend, setLegend] = useState<string | null>(null)
  return (
    <div
      className="relative flex items-center text-2xs text-subtle"
      onMouseLeave={() => setLegend(null)}
    >
      <span className="mr-1">Less</span>
      {LEVELS.map((level) => (
        <button
          type="button"
          key={level.label}
          aria-label={level.label}
          className="grid h-7 w-5 place-items-center rounded-sm pointer-coarse:w-7"
          onMouseEnter={() => setLegend(level.label)}
          onFocus={() => setLegend(level.label)}
          onBlur={() => setLegend(null)}
          onClick={() => setLegend(level.label)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setLegend(null)
          }}
        >
          <span className={cn('size-3 rounded-xs', level.className)} />
        </button>
      ))}
      <span className="ml-1">More</span>
      {legend && (
        <span className="stats-tip bottom-full left-1/2 mb-1.5">{legend}</span>
      )}
    </div>
  )
}
