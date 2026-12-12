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
import { localDay } from '@/lib/stats/model'
import {
  formatDuration,
  weekOffset,
  type YearSummary,
} from '@/lib/stats/summary'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
/** Minutes a day needs to reach each shade. */
const LEVELS = [
  { min: 0, className: 'bg-highlight-med/60', label: '没有记录' },
  { min: 0, className: 'bg-accent/30', label: '不足 15 分钟' },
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
  const [pinned, pin] = useState<number | null>(null)
  const [hover, setHover] = useState<{
    i: number
    x: number
    y: number
  } | null>(null)
  const [edges, setEdges] = useState({ left: false, right: false, away: false })
  const [legend, setLegend] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const firstInMonth =
    month === null
      ? initial
      : summary.days.findIndex((d) => Number(d.date.slice(5, 7)) === month + 1)
  const selected = pinned ?? firstInMonth
  const centerDay = useEffectEvent((el: HTMLDivElement) => {
    const cell = el.querySelector<HTMLElement>(`[data-day="${selected}"]`)
    if (cell)
      el.scrollLeft =
        cell.offsetLeft -
        (month !== null && pinned === null ? 24 : el.clientWidth / 2)
  })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const home = el.querySelector<HTMLElement>(`[data-day="${initial}"]`)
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
    observer.observe(el)
    el.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [initial])
  useEffect(() => {
    if (month !== null)
      card.current?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      })
  }, [month])
  const reset = () => {
    pin(null)
    setHover(null)
    onMonth(null)
    scroller.current
      ?.querySelector(`[data-day="${initial}"]`)
      ?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }
  const offset = weekOffset(summary.year)
  const columns = Math.ceil((offset + summary.days.length) / 7)
  const template = { gridTemplateColumns: `repeat(${columns}, var(--cell))` }
  const months = Array.from({ length: 12 }, (_, m) => {
    const first = summary.days.findIndex(
      (d) => Number(d.date.slice(5, 7)) === m + 1,
    )
    return { label: `${m + 1}月`, column: Math.floor((offset + first) / 7) + 1 }
  })
  const day = summary.days[pinned ?? firstInMonth]
  const monthDays =
    month === null
      ? []
      : summary.days.filter(
          (d) => Number(d.date.slice(5, 7)) === month + 1 && d.ms > 0,
        )
  const monthLabel =
    month === null
      ? null
      : `${month + 1} 月 · ${monthDays.length} 天 · ${formatDuration(summary.months[month])}`
  const tip = hover && summary.days[hover.i]

  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      reset()
      return
    }
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[
      e.key
    ]
    if (step === undefined) {
      return
    }
    e.preventDefault()
    const current = Number((e.target as HTMLElement).dataset.day ?? selected)
    const next = Math.min(Math.max(current + step, 0), summary.days.length - 1)
    setHover(null)
    pin(next)
    e.currentTarget.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus()
  }

  return (
    <Card
      title={title}
      meta={<span className="font-mono">{monthLabel ?? meta}</span>}
    >
      <div
        ref={card}
        className="relative mt-4 flex scroll-mt-20 gap-2 pt-1 [--cell:12px] @min-[726px]:@max-[867px]:[--cell:10px]"
      >
        <div
          aria-hidden
          className="grid grid-rows-[16px_repeat(7,var(--cell))] gap-y-0.75 text-[10px] leading-3 text-subtle"
        >
          <span />
          {['一', '', '三', '', '五', '', '日'].map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <div
          ref={scroller}
          onScroll={() => setHover(null)}
          className={cn(
            'relative min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto overscroll-x-contain px-1 pb-1.5',
            edges.left && 'mask-l-from-[calc(100%-16px)]',
            edges.right && 'mask-r-from-[calc(100%-16px)]',
          )}
        >
          <div className="flex w-max flex-col gap-0.75">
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
              onMouseLeave={() => setHover(null)}
              className="grid grid-flow-col grid-rows-[repeat(7,var(--cell))] gap-0.75"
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
                    'size-[var(--cell)] rounded-[3px] transition-colors duration-100 hover:brightness-90 focus-visible:-outline-offset-2 focus-visible:outline-text dark:hover:brightness-125',
                    d.future
                      ? 'inset-ring-1 inset-ring-highlight-med/60'
                      : shade(d.ms),
                    month !== null &&
                      i !== pinned &&
                      Number(d.date.slice(5, 7)) !== month + 1 &&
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
              left: `clamp(105px, ${hover.x}px, 100% - 105px)`,
              bottom: `calc(100% - ${hover.y}px + 6px)`,
            }}
          >
            {describeDate(tip.date)} · {describeDay(tip)}
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-h-7 flex-wrap items-center gap-x-2 text-xs">
          <p aria-live="polite">
            {month !== null && pinned === null ? (
              <b>{month + 1} 月听力记录</b>
            ) : (
              <>
                <b>{day.date === todayKey ? '今天' : describeDate(day.date)}</b>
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
              {todayIndex >= 0 ? '回到今天' : '重置'}
            </button>
          )}
        </div>
        <div
          className="relative flex items-center text-[11px] text-subtle"
          onMouseLeave={() => setLegend(null)}
        >
          <span className="mr-1">少</span>
          {LEVELS.map((level) => (
            <button
              type="button"
              key={level.label}
              aria-label={level.label}
              className="grid h-7 w-5 place-items-center rounded pointer-coarse:w-7"
              onMouseEnter={() => setLegend(level.label)}
              onFocus={() => setLegend(level.label)}
              onBlur={() => setLegend(null)}
              onClick={() => setLegend(level.label)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setLegend(null)
              }}
            >
              <span className={cn('size-3 rounded-[3px]', level.className)} />
            </button>
          ))}
          <span className="ml-1">多</span>
          {legend && (
            <span className="stats-tip bottom-full left-1/2">{legend}</span>
          )}
        </div>
      </div>
    </Card>
  )
}
