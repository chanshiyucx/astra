'use client'

import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useCatalog } from '@/components/shell/catalog'
import { useNavActions } from '@/components/shell/nav'
import { Notice } from '@/components/shell/notice'
import { Bars } from '@/components/stats/bars'
import { Card } from '@/components/stats/card'
import { Heatmap } from '@/components/stats/heatmap'
import { LessonTable } from '@/components/stats/lesson-table'
import { RejectedBatches, SyncButton } from '@/components/stats/stats-status'
import { useToday } from '@/components/stats/use-today'
import { cn } from '@/lib/cn'
import { count, noun } from '@/lib/plural'
import {
  loadStats,
  refreshStats,
  statsStore,
  useStats,
  useStatsData,
} from '@/lib/stats/recorder'
import {
  currentStreak,
  durationParts,
  formatDuration,
  formatHourRange,
  statsYears,
  summarizeYear,
} from '@/lib/stats/summary'

function StatsTitle() {
  return (
    <div className="flex items-center gap-1">
      <StatsBack />
      <h1 className="text-2xl/tight font-bold max-md:hidden">Stats</h1>
    </div>
  )
}

function StatsBack() {
  const { exitStats } = useNavActions()
  return (
    <button
      type="button"
      aria-label="Back to lessons"
      title="Back to lessons"
      onClick={exitStats}
      className="group -ml-2 grid size-10 shrink-0 place-items-center rounded-xl text-subtle transition-colors hover:text-text"
    >
      <span className="grid size-7 place-items-center rounded-lg transition-colors group-hover:bg-overlay">
        <LeftRegular
          size={21}
          aria-hidden
          className="transition-transform motion-safe:group-hover:-translate-x-0.5"
        />
      </span>
    </button>
  )
}

function StatsShell({
  header,
  children,
}: {
  header?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="@container mx-auto flex w-full max-w-240 flex-col gap-5 px-4 pt-5 pb-12 md:px-10 md:pt-9 md:pb-16 md:max-lg:sidebar-collapsed:px-16">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <StatsTitle />
          {header}
        </div>
        {children}
      </div>
    </div>
  )
}

export function StatsLoading() {
  return (
    <StatsShell>
      <StatsSkeleton />
    </StatsShell>
  )
}

export function StatsView() {
  const status = useStats((s) => s.status)
  const today = useToday()
  const retryRef = useRef<AbortController | null>(null)
  useEffect(() => () => retryRef.current?.abort(), [])

  if (status === 'ready' && today) {
    return <StatsReady today={today} />
  }
  if (status === 'ready' || status === 'loading') {
    return <StatsLoading />
  }
  const retry = () => {
    retryRef.current?.abort()
    const controller = new AbortController()
    retryRef.current = controller
    statsStore.setState({ status: 'loading' })
    void loadStats(controller.signal, true)
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto w-full max-w-240 px-4 pt-5 md:px-10 md:pt-9 md:max-lg:sidebar-collapsed:px-16">
        <StatsTitle />
      </div>
      {status === 'off' ? (
        <Notice>Stats aren’t enabled on this site.</Notice>
      ) : (
        <Notice action={{ label: 'Try again', onClick: retry }}>
          <p role="alert">Couldn’t load your stats.</p>
        </Notice>
      )}
    </div>
  )
}

function StatsReady({ today }: { today: Date }) {
  const catalog = useCatalog()
  const summaries = useStats((s) => s.lessons)
  // A new snapshot without counts (after an upload) asks for them again.
  const staleFor = useStats((s) => (s.summariesStale ? s.server : null))
  // Sentence counts are worked out on the server, so bring them up to date.
  useEffect(() => {
    const controller = new AbortController()
    void refreshStats(controller.signal)
    return () => controller.abort()
  }, [staleFor])

  const data = useStatsData()
  const years = statsYears(data, today)
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState<number | null>(null)
  const chooseYear = (value: number) => {
    setMonth(null)
    setYear(value)
  }
  const summary = summarizeYear(data, year, today)
  const thisYear = year === today.getFullYear()
  // Past years have no running streak, so show their longest instead.
  const streak = thisYear ? currentStreak(data, today) : summary.longest
  const peak = peakOf(summary.hours)
  const hours = Math.max(...summary.months) >= 3_600_000

  const index = years.indexOf(year)
  const prevYear = index > 0 ? years[index - 1] : null
  const nextYear = index < years.length - 1 ? years[index + 1] : null

  return (
    <StatsShell
      header={
        <div className="flex flex-wrap items-center gap-3 md:gap-4">
          <SyncButton />
          {years.length === 1 ? (
            <span className="font-mono text-sm font-bold text-subtle">
              {year}
            </span>
          ) : (
            <div
              role="group"
              aria-label="Year"
              className="flex items-center gap-0.5 rounded-xl bg-overlay p-1"
            >
              <YearButton
                label="Previous year"
                year={prevYear}
                onPick={chooseYear}
                icon={<LeftRegular size={16} aria-hidden />}
              />
              <span className="min-w-14 text-center font-mono text-sm font-bold">
                {year}
              </span>
              <YearButton
                label="Next year"
                year={nextYear}
                onPick={chooseYear}
                icon={<RightRegular size={16} aria-hidden />}
              />
            </div>
          )}
        </div>
      }
    >
      <RejectedBatches />
      <div className="grid grid-cols-2 gap-2.5 @lg:gap-3 @xl:grid-cols-4">
        <Tile label="Total time">
          <Duration ms={summary.totalMs} />
        </Tile>
        <Tile label="Active days">
          <Big>{summary.activeDays}</Big>
          <Unit>{noun(summary.activeDays, 'day')}</Unit>
        </Tile>
        <Tile
          label={thisYear ? 'Streak' : 'Longest streak'}
          badge={
            thisYear && summary.longest > 0 ? (
              <span
                title={`Longest streak in ${year}: ${count(summary.longest, 'day')}`}
                className="rounded-full bg-accent/8 px-1.5 py-0.5 text-3xs whitespace-nowrap text-subtle"
              >
                Best {summary.longest}
              </span>
            ) : null
          }
        >
          <Big className="text-accent">{streak}</Big>
          <Unit>{noun(streak, 'day')}</Unit>
        </Tile>
        <Tile label="Daily average">
          <Duration ms={summary.avgMs} />
        </Tile>
      </div>

      {/* Each chart remounts per year, resetting its pins, hover and scroll. */}
      <Heatmap
        key={`heatmap-${year}`}
        summary={summary}
        today={today}
        month={month}
        onMonth={setMonth}
        title="Daily listening"
        meta={`${count(summary.activeDays, 'day')} · ${formatDuration(summary.totalMs)}`}
      />

      <div
        key={`bars-${year}`}
        className="grid min-w-0 grid-cols-1 gap-5 @2xl:grid-cols-2"
      >
        <Card title="By month" meta={hours ? 'In hours' : 'In minutes'}>
          <Bars
            values={summary.months}
            highlight={month ?? (thisYear ? today.getMonth() : null)}
            unit={hours ? 'hours' : 'minutes'}
            selected={month}
            onPick={(m) => setMonth((prev) => (prev === m ? null : m))}
          />
        </Card>
        <Card
          title="By hour"
          meta={
            peak === null ? 'Local time' : `Peak · ${formatHourRange(peak)}`
          }
        >
          <Bars values={summary.hours} highlight={peak} />
        </Card>
      </div>

      <LessonTable catalog={catalog} data={data} summaries={summaries ?? []} />
    </StatsShell>
  )
}

function Duration({ ms }: { ms: number }) {
  return (
    <>
      {durationParts(ms).map(({ value, unit }) => (
        <span key={unit} className="inline-flex items-baseline gap-1">
          <Big>{value}</Big>
          <Unit>{unit}</Unit>
        </span>
      ))}
    </>
  )
}

function peakOf(values: number[]): number | null {
  const max = Math.max(...values)
  return max > 0 ? values.indexOf(max) : null
}

function YearButton({
  label,
  year,
  onPick,
  icon,
}: {
  label: string
  year: number | null
  onPick: (year: number) => void
  icon: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={year === null}
      onClick={() => year !== null && onPick(year)}
      className="grid h-8 w-9 place-items-center rounded-lg text-text transition hover:enabled:bg-surface disabled:opacity-35"
    >
      {icon}
    </button>
  )
}

function Tile({
  label,
  badge,
  children,
}: {
  label: string
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-2xl bg-base px-3 py-4 @sm:px-4 @3xl:px-5">
      <span className="flex min-h-5 flex-wrap items-center justify-between gap-1">
        <span className="text-xs text-subtle">{label}</span>
        {badge}
      </span>
      <span className="flex flex-wrap items-baseline gap-1">{children}</span>
    </div>
  )
}

function Big({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      key={String(children)}
      className={cn(
        'stats-number font-mono text-xl/none font-bold tracking-tight @sm:text-2xl/none @3xl:text-3xl/none',
        className,
      )}
    >
      {children}
    </span>
  )
}

function Unit({ children }: { children: ReactNode }) {
  return <span className="text-xs text-subtle @lg:text-sm">{children}</span>
}

const SKELETON_TILES = ['Total time', 'Active days', 'Streak', 'Daily average']
const SKELETON_CHARTS = ['By month', 'By hour']

function StatsSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">Loading stats</span>
      <div className="grid grid-cols-2 gap-2.5 @lg:gap-3 @xl:grid-cols-4">
        {SKELETON_TILES.map((label) => (
          <Tile key={label} label={label}>
            <span className="stats-placeholder my-0.5 h-4.5 w-14 rounded-md bg-overlay @sm:h-5 @3xl:h-6.5" />
          </Tile>
        ))}
      </div>
      <Card title="Daily listening">
        <div className="mt-4 mb-10 h-33 rounded-lg bg-overlay/40" />
      </Card>
      <div className="grid min-w-0 grid-cols-1 gap-5 @2xl:grid-cols-2">
        {SKELETON_CHARTS.map((title) => (
          <Card key={title} title={title}>
            <div className="mt-5 h-35" />
          </Card>
        ))}
      </div>
      <Card title="Lessons" />
    </div>
  )
}
