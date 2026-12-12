'use client'

import { ChartVerticalRegular } from '@mingcute/react/core-regular/chart-vertical'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useNav } from '@/components/shell/nav'
import { cn } from '@/lib/cn'
import { localDay, type StatsData } from '@/lib/stats/model'
import { useStats, useStatsData } from '@/lib/stats/recorder'
import { currentStreak, formatDuration } from '@/lib/stats/summary'

const WEEK = ['一', '二', '三', '四', '五', '六', '日']
const EMPTY_WEEK = WEEK.map((label) => ({
  label,
  date: '',
  ms: 0,
  isToday: false,
  future: false,
}))

/** Sidebar link to the stats page with today's minutes, the streak and this week at a glance. */
export function StatsEntry() {
  const pathname = usePathname()
  const { setOpen, markStatsEntry, exitStats } = useNav()
  const status = useStats((s) => s.status)
  const data = useStatsData()
  if (status === 'off') {
    return null
  }
  const active = pathname === '/stats'
  // Only once loaded, which is always in the browser: the server render has no "today".
  // Until then the same layout shows placeholders, so the sidebar does not jump.
  const glance = status === 'ready' ? glanceOf(data) : null
  const week = glance?.week ?? EMPTY_WEEK

  return (
    <Link
      href={active ? '/' : '/stats'}
      title={active ? '返回学习' : undefined}
      onNavigate={(event) => {
        if (active) {
          event.preventDefault()
          exitStats()
        } else markStatsEntry()
      }}
      aria-current={active ? 'page' : undefined}
      onClick={() => setOpen(false)}
      className={cn(
        'mt-auto flex shrink-0 flex-col gap-3 rounded-[14px] p-3.5 transition-[background-color,box-shadow] duration-200 ease-out',
        active ? 'bg-surface shadow-card' : 'hover:bg-overlay',
      )}
    >
      <span className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent/12 text-accent">
          <ChartVerticalRegular size={18} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.75">
          <span className="text-sm font-bold">学习统计</span>
          <span className="truncate text-xs text-subtle">
            今天 {glance ? formatDuration(glance.todayMs) : '– 分钟'}
          </span>
        </span>
        <span className="flex flex-col items-end gap-0.5">
          <span
            key={glance?.streak}
            className="stats-number font-mono text-[15px] font-bold"
          >
            {glance ? glance.streak : '–'} 天
          </span>
          <span className="text-[11px] text-subtle">连续天数</span>
        </span>
      </span>
      <span aria-hidden className="grid grid-cols-7 gap-1">
        {week.map((d) => (
          <span
            key={d.label}
            title={
              d.date
                ? `${d.date} · ${d.future ? '还没到这一天' : formatDuration(d.ms)}`
                : undefined
            }
            className="flex flex-col items-center gap-1"
          >
            <span
              className={cn(
                'h-1.5 w-full rounded-full',
                d.ms >= 15 * 60000
                  ? 'bg-accent'
                  : d.ms > 0
                    ? 'bg-accent/45'
                    : 'bg-highlight-med',
                d.future && 'opacity-50',
                d.isToday &&
                  'ring-[1.5px] ring-accent ring-offset-1 ring-offset-surface',
              )}
            />
            <span
              className={cn(
                'text-[10px]',
                d.isToday ? 'font-bold text-accent' : 'text-subtle',
              )}
            >
              {d.label}
            </span>
          </span>
        ))}
      </span>
    </Link>
  )
}

function glanceOf(data: StatsData) {
  const today = new Date()
  const monday = today.getDate() - ((today.getDay() + 6) % 7)
  const todayKey = localDay(today)
  return {
    todayMs: data.days[todayKey]?.ms ?? 0,
    streak: currentStreak(data, today),
    week: WEEK.map((label, i) => {
      const date = new Date(today.getFullYear(), today.getMonth(), monday + i)
      const key = localDay(date)
      return {
        label,
        date: `${date.getMonth() + 1} 月 ${date.getDate()} 日`,
        ms: data.days[key]?.ms ?? 0,
        isToday: key === todayKey,
        future: key > todayKey,
      }
    }),
  }
}
