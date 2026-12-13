'use client'

import { ChartVerticalRegular } from '@mingcute/react/core-regular/chart-vertical'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { useNavActions } from '@/components/shell/nav'
import { useToday } from '@/components/stats/use-today'
import { cn } from '@/lib/cn'
import { insetLeft, percent } from '@/lib/dom'
import { noun } from '@/lib/plural'
import { STATS_PATH } from '@/lib/routes'
import { localDay, type DayStats } from '@/lib/stats/model'
import { useStats, useStatsDays } from '@/lib/stats/recorder'
import { currentStreak, formatDay, formatDuration } from '@/lib/stats/summary'

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
// A day at or past this many minutes fills its bar.
const FULL_DAY_MS = 15 * 60_000
const EMPTY_WEEK = WEEK.map((label, i) => ({
  key: i,
  label,
  date: '',
  ms: 0,
  isToday: false,
  future: false,
}))

export function StatsEntry() {
  const pathname = usePathname()
  const { setOpen, markStatsEntry, exitStats } = useNavActions()
  const today = useToday()
  const status = useStats((s) => s.status)
  const days = useStatsDays()
  if (status === 'off') return null
  const active = pathname === STATS_PATH
  // Only once loaded and in the browser: the server render has no "today".
  // Until then the same layout shows placeholders, so the sidebar does not jump.
  const glance = status === 'ready' && today ? glanceOf(days, today) : null

  return (
    <Link
      href={active ? '/' : STATS_PATH}
      title={active ? 'Back to lessons' : undefined}
      onNavigate={(event) => {
        if (active) {
          event.preventDefault()
          exitStats()
        } else {
          markStatsEntry()
        }
      }}
      aria-current={active ? 'page' : undefined}
      onClick={() => setOpen(false)}
      className={cn(
        'mt-auto flex shrink-0 flex-col gap-3 rounded-2xl p-3.5 transition duration-200 ease-out',
        active ? 'bg-surface shadow-card' : 'hover:bg-overlay',
      )}
    >
      <span className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent">
          <ChartVerticalRegular size={18} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.75">
          <span className="text-sm font-bold">Stats</span>
          <span className="truncate text-xs text-subtle">
            Today {glance ? formatDuration(glance.todayMs) : '– min'}
          </span>
        </span>
        <span className="flex flex-col items-end gap-0.5">
          <span
            key={glance?.streak}
            className="stats-number flex items-baseline gap-1"
          >
            <span className="font-mono text-md font-bold">
              {glance ? glance.streak : '–'}
            </span>
            <span className="text-xs text-subtle">
              {noun(glance?.streak ?? 0, 'day')}
            </span>
          </span>
          <span className="text-2xs text-subtle">Streak</span>
        </span>
      </span>
      <WeekStrip week={glance?.week ?? EMPTY_WEEK} ready={glance !== null} />
    </Link>
  )
}

function WeekStrip({
  week,
  ready,
}: {
  week: typeof EMPTY_WEEK
  ready: boolean
}) {
  const [hovered, setHovered] = useState<number | null>(null)
  const tipDay = hovered !== null && ready ? week[hovered] : null
  return (
    <span
      aria-hidden
      // Empty title suppresses the parent Link's native tooltip while our day tip is visible.
      title={tipDay ? '' : undefined}
      onPointerLeave={() => setHovered(null)}
      className="relative grid grid-cols-7 gap-1"
    >
      {week.map((d) => (
        <span
          key={d.key}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch' && d.date) setHovered(d.key)
          }}
          className="flex flex-col items-center gap-1"
        >
          <span
            className={cn(
              'h-1.5 w-full rounded-full transition-[background-color,filter] duration-200',
              d.ms >= FULL_DAY_MS
                ? 'bg-accent'
                : d.ms > 0
                  ? 'bg-accent/45'
                  : 'bg-highlight-med',
              d.future && 'opacity-50',
              hovered === d.key && 'brightness-90 dark:brightness-125',
              // An outline's offset stays transparent over any card background.
              d.isToday && 'outline-1 outline-offset-1 outline-accent',
            )}
          />
          <span
            className={cn(
              'text-3xs transition-colors',
              d.isToday || hovered === d.key
                ? 'font-bold text-accent'
                : 'text-subtle',
            )}
          >
            {d.label}
          </span>
        </span>
      ))}
      {tipDay && (
        <span
          className="stats-tip bottom-full mb-2"
          style={{
            left: insetLeft(percent((tipDay.key + 0.5) / 7), 68),
          }}
        >
          {tipDay.date} ·{' '}
          {tipDay.future ? 'Not yet' : formatDuration(tipDay.ms)}
        </span>
      )}
    </span>
  )
}

function glanceOf(days: Record<string, DayStats>, today: Date) {
  const monday = today.getDate() - ((today.getDay() + 6) % 7)
  const todayKey = localDay(today)
  return {
    todayMs: days[todayKey]?.ms ?? 0,
    streak: currentStreak({ days }, today),
    week: WEEK.map((label, i) => {
      const date = new Date(today.getFullYear(), today.getMonth(), monday + i)
      const key = localDay(date)
      return {
        key: i,
        label,
        date: formatDay(key),
        ms: days[key]?.ms ?? 0,
        isToday: key === todayKey,
        future: key > todayKey,
      }
    }),
  }
}
