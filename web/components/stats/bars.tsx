'use client'

import { useState } from 'react'
import { cn } from '@/lib/cn'
import { canHover, insetLeft, percent } from '@/lib/dom'
import { formatDuration, formatHourRange, monthName } from '@/lib/stats/summary'

// Tooltip offsets, in px: the axis row below the bars plus a gap, and the
// value printed above a month's bar.
const AXIS_ROW = 34
const VALUE_LABEL = 14
const BAR_MAX_PX = 96

/** Per unit: ms per axis step, the smallest ceiling in steps, and label precision. */
const SCALES = {
  minutes: { step: 60_000, floor: 15, digits: 0 },
  hours: { step: 3_600_000, floor: 1, digits: 1 },
}
// The hour-of-day chart counts minutes without labeling its bars.
const HOURLY = { step: 60_000, floor: 5, digits: 0 }
const HOUR_TICKS = [0, 6, 12, 18, 24]

type Props = {
  values: number[]
  highlight: number | null
  unit?: 'minutes' | 'hours'
  selected?: number | null
  onPick?: (month: number) => void
}

export function Bars({ values, highlight, unit, selected, onPick }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const [focus, setFocus] = useState<number | null>(null)
  const active = hover ?? focus
  const [cursor, setCursor] = useState(0)
  const { step, floor, digits } = unit ? SCALES[unit] : HOURLY
  const ceiling =
    Math.max(floor, Math.ceil(Math.max(0, ...values) / step)) * step
  const barHeight = (ms: number) =>
    ms ? Math.max(3, (BAR_MAX_PX * ms) / ceiling) : 2
  const valueLabel = (ms: number) => {
    const least = 10 ** -digits
    const value = ms / step
    return value < least ? `<${least}` : Number(value.toFixed(digits))
  }
  const describe = (i: number) =>
    `${unit ? monthName(i) : formatHourRange(i)} · ${formatDuration(values[i])}`
  return (
    <div
      className="relative mt-5"
      onPointerLeave={() => setHover(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(null)
      }}
    >
      <div className="pointer-events-none absolute inset-x-0 top-5 h-24 border-y border-dashed border-highlight-med/60 before:absolute before:inset-x-0 before:top-1/2 before:border-t before:border-dashed before:border-highlight-med/60" />
      <div
        role="group"
        aria-label={
          unit
            ? 'Listening by month. Arrow keys move between months; choose one to show it in the calendar.'
            : 'Listening by hour of day. Arrow keys move between hours.'
        }
        className="relative flex h-29 items-end"
      >
        {values.map((ms, i) => (
          <button
            type="button"
            key={i}
            aria-label={describe(i)}
            aria-pressed={onPick ? selected === i : undefined}
            tabIndex={i === cursor ? 0 : -1}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') setHover(i)
            }}
            onFocus={(e) => {
              setCursor(i)
              if (e.currentTarget.matches(':focus-visible')) setFocus(i)
            }}
            onClick={(e) => {
              e.currentTarget.focus({ preventScroll: true })
              if (!canHover()) setFocus(i)
              onPick?.(i)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                const next =
                  e.key === 'ArrowRight'
                    ? e.currentTarget.nextElementSibling
                    : e.currentTarget.previousElementSibling
                if (next instanceof HTMLElement) {
                  setHover(null)
                  next.focus()
                }
              }
              if (e.key === 'Escape') {
                e.currentTarget.blur()
                setHover(null)
              }
            }}
            className={cn(
              'relative flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-md transition-colors hover:bg-accent/5 focus-visible:outline-offset-0',
              unit ? 'px-0.5' : 'px-px',
            )}
          >
            {unit && ms > 0 && (
              <span className="mb-1 font-mono text-3xs/3 text-subtle">
                {valueLabel(ms)}
              </span>
            )}
            <span
              className={cn(
                'stats-bar w-full max-w-5 rounded-t-sm rounded-b-xs transition-[background-color,opacity,height] duration-200',
                !ms
                  ? selected === i
                    ? 'bg-accent'
                    : 'bg-highlight-med'
                  : i === (active ?? highlight)
                    ? 'bg-accent'
                    : 'bg-accent/50',
                active !== null && active !== i && 'opacity-60',
              )}
              style={{ height: barHeight(ms) }}
            />
          </button>
        ))}
      </div>
      <div
        aria-hidden
        className={cn(
          'mt-2 flex font-mono text-2xs text-subtle',
          !unit && 'justify-between',
        )}
      >
        {unit
          ? values.map((_, i) => (
              <span
                key={i}
                className={cn(
                  'flex-1 text-center',
                  i === highlight && 'font-bold text-accent',
                )}
              >
                {monthName(i, 'narrow')}
              </span>
            ))
          : HOUR_TICKS.map((n) => <span key={n}>{n}</span>)}
      </div>
      {active !== null && (
        <span
          className="stats-tip"
          style={{
            left: insetLeft(percent((active + 0.5) / values.length), 76),
            bottom:
              AXIS_ROW +
              (unit && values[active] > 0 ? VALUE_LABEL : 0) +
              barHeight(values[active]),
          }}
        >
          {describe(active)}
        </span>
      )}
    </div>
  )
}
