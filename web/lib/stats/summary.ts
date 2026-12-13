import { localDay, type StatsData } from './model.ts'

export type DayCell = { date: string; ms: number; future: boolean }

export type YearSummary = {
  year: number
  totalMs: number
  activeDays: number
  avgMs: number
  longest: number
  months: number[]
  hours: number[]
  days: DayCell[]
}

function dayMs(data: StatsData, date: Date): number {
  return data.days[localDay(date)]?.ms ?? 0
}

export function summarizeYear(
  data: StatsData,
  year: number,
  today: Date,
): YearSummary {
  const todayKey = localDay(today)
  const months = Array<number>(12).fill(0)
  const hours = Array<number>(24).fill(0)
  const days: DayCell[] = []
  let totalMs = 0
  let activeDays = 0
  let longest = 0
  let run = 0
  for (let d = new Date(year, 0, 1); d.getFullYear() === year;) {
    const date = localDay(d)
    const day = data.days[date]
    const ms = day?.ms ?? 0
    days.push({ date, ms, future: date > todayKey })
    if (ms > 0) {
      totalMs += ms
      activeDays += 1
      months[d.getMonth()] += ms
      for (const [hour, hourMs] of Object.entries(day.hours)) {
        hours[Number(hour)] += hourMs
      }
    }
    run = ms > 0 ? run + 1 : 0
    longest = Math.max(longest, run)
    d = new Date(year, d.getMonth(), d.getDate() + 1)
  }
  return {
    year,
    totalMs,
    activeDays,
    avgMs: activeDays ? totalMs / activeDays : 0,
    longest,
    months,
    hours,
    days,
  }
}

/** Consecutive listening days up to today, or up to yesterday while today has none yet. */
export function currentStreak(data: StatsData, today: Date): number {
  let d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (dayMs(data, d) === 0) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)
  }
  let streak = 0
  while (dayMs(data, d) > 0) {
    streak += 1
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)
  }
  return streak
}

export function statsYears(data: StatsData, today: Date): number[] {
  const now = today.getFullYear()
  const first = Object.keys(data.days)
    .filter((date) => data.days[date].ms > 0)
    .reduce((min, date) => Math.min(min, Number(date.slice(0, 4))), now)
  return Array.from({ length: now - first + 1 }, (_, i) => first + i)
}

/** Monday-first empty leading cells before Jan 1. */
export function weekOffset(year: number): number {
  return (new Date(year, 0, 1).getDay() + 6) % 7
}

export function formatDuration(ms: number): string {
  if (ms > 0 && ms < 60000)
    return `${Math.min(59, Math.max(1, Math.floor(ms / 1000)))} sec`
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) {
    return `${minutes} min`
  }
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} hr ${m} min` : `${h} hr`
}

const MONTH_FORMATS = {
  short: new Intl.DateTimeFormat('en-US', { month: 'short' }),
  long: new Intl.DateTimeFormat('en-US', { month: 'long' }),
  narrow: new Intl.DateTimeFormat('en-US', { month: 'narrow' }),
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

export function monthName(
  month: number,
  width: 'short' | 'long' | 'narrow' = 'short',
): string {
  return MONTH_FORMATS[width].format(new Date(2000, month, 1))
}

export function formatDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return DAY_FORMAT.format(new Date(y, m - 1, d))
}
