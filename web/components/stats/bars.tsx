'use client'

import { useState } from 'react'
import { cn } from '@/lib/cn'
import { formatDuration, monthName } from '@/lib/stats/summary'

// Tooltip offsets, in px: the axis row below the bars plus a gap, and the
// value printed above a month's bar.
const AXIS_ROW = 34
const VALUE_LABEL = 14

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
  const max = Math.max(0, ...values)
  const step = unit === 'hours' ? 3600000 : 60000
  const ceiling =
    Math.max(unit === 'minutes' ? 15 : unit ? 1 : 5, Math.ceil(max / step)) *
    step
  const barHeight = (ms: number) => (ms ? Math.max(3, (96 * ms) / ceiling) : 2)
  const describe = (i: number) =>
    `${unit ? monthName(i) : `${String(i).padStart(2, '0')}:00–${String(i + 1).padStart(2, '0')}:00`} · ${formatDuration(values[i])}`
  return (
    <div
      className="relative mt-5"
      onMouseLeave={() => setHover(null)}
      onBlur={() => setFocus(null)}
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
        {values.map((ms, i) => {
          const label = ms / step
          return (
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
                if (!window.matchMedia('(hover: hover)').matches) setFocus(i)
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
                  {label < (unit === 'hours' ? 0.1 : 1)
                    ? unit === 'minutes'
                      ? '<1'
                      : '<0.1'
                    : Number(label.toFixed(unit === 'hours' ? 1 : 0))}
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
          )
        })}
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
          : [0, 6, 12, 18, 24].map((n) => <span key={n}>{n}</span>)}
      </div>
      {active !== null && (
        <span
          className="stats-tip"
          style={{
            left: `clamp(76px, ${((active + 0.5) * 100) / values.length}%, 100% - 76px)`,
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
