'use client'

import { CheckRegular } from '@mingcute/react/core-regular/check'
import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { useEffect, useState, type ReactNode } from 'react'
import { useNav } from '@/components/shell/nav'
import { Notice } from '@/components/shell/notice'
import { Bars } from '@/components/stats/bars'
import { Card } from '@/components/stats/card'
import { Heatmap } from '@/components/stats/heatmap'
import {
  LessonTable,
  type CatalogLesson,
} from '@/components/stats/lesson-table'
import { cn } from '@/lib/cn'
import { count, noun } from '@/lib/plural'
import { localDay } from '@/lib/stats/model'
import {
  flushStats,
  loadStats,
  refreshStats,
  statsStore,
  usePendingStats,
  useStats,
  useStatsData,
} from '@/lib/stats/recorder'
import {
  currentStreak,
  formatDuration,
  statsYears,
  summarizeYear,
} from '@/lib/stats/summary'

function StatsBack() {
  const { exitStats } = useNav()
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
      <div className="@container mx-auto flex w-full max-w-240 flex-col gap-5 px-4 pt-5 pb-12 md:px-10 md:pt-9 md:pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <div className="flex items-center gap-1">
            <StatsBack />
            <h1 className="text-2xl/tight font-bold max-md:hidden">Stats</h1>
          </div>
          {header}
        </div>
        {children}
      </div>
    </div>
  )
}

export function StatsView({ catalog }: { catalog: CatalogLesson[] }) {
  const status = useStats((s) => s.status)

  if (status === 'ready') return <StatsReady catalog={catalog} />
  if (status === 'loading') {
    return (
      <StatsShell>
        <StatsSkeleton />
      </StatsShell>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-240 items-center gap-1 px-4 pt-5 md:px-10 md:pt-9">
        <StatsBack />
        <h1 className="text-2xl/tight font-bold max-md:hidden">Stats</h1>
      </div>
      {status === 'off' ? (
        <Notice>Stats aren’t enabled on this site.</Notice>
      ) : (
        <Notice action={{ label: 'Try again', onClick: retryStats }}>
          <p role="alert">Couldn’t load your stats.</p>
        </Notice>
      )}
    </div>
  )
}

function retryStats() {
  statsStore.setState({ status: 'loading' })
  void loadStats(new AbortController().signal, true)
}

function StatsReady({ catalog }: { catalog: CatalogLesson[] }) {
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
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    const syncDay = () => {
      const now = new Date()
      setToday((prev) => (localDay(prev) === localDay(now) ? prev : now))
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      )
      timer = window.setTimeout(
        syncDay,
        nextMidnight.getTime() - now.getTime() + 1000,
      )
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        window.clearTimeout(timer)
        syncDay()
      }
    }
    timer = window.setTimeout(syncDay, 0)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  const years = statsYears(data, today)
  const [year, setYear] = useState(today.getFullYear())
  const summary = summarizeYear(data, year, today)
  const streak = currentStreak(data, today)
  const peak = peakOf(summary.hours)
  const [month, setMonth] = useState<number | null>(null)
  const chooseYear = (value: number) => {
    setMonth(null)
    setYear(value)
  }
  const hours = Math.max(...summary.months) >= 3600000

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
          label={year === today.getFullYear() ? 'Streak' : 'Longest streak'}
          badge={
            year === today.getFullYear() && summary.longest > 0 ? (
              <span
                title={`Longest streak in ${year}: ${count(summary.longest, 'day')}`}
                className="rounded-full bg-accent/8 px-1.5 py-0.5 text-3xs whitespace-nowrap text-subtle"
              >
                Best {summary.longest}
              </span>
            ) : null
          }
        >
          <Big className="text-accent">
            {year === today.getFullYear() ? streak : summary.longest}
          </Big>
          <Unit>
            {noun(
              year === today.getFullYear() ? streak : summary.longest,
              'day',
            )}
          </Unit>
        </Tile>
        <Tile label="Daily average">
          <Duration ms={summary.avgMs} />
        </Tile>
      </div>

      <Heatmap
        key={year}
        summary={summary}
        today={today}
        month={month}
        onMonth={setMonth}
        title="Daily listening"
        meta={`${count(summary.activeDays, 'day')} · ${formatDuration(summary.totalMs)}`}
      />

      <div
        key={year}
        className="grid min-w-0 grid-cols-1 gap-5 @2xl:grid-cols-2"
      >
        <Card title="By month" meta={hours ? 'In hours' : 'In minutes'}>
          <Bars
            values={summary.months}
            highlight={
              month ?? (year === today.getFullYear() ? today.getMonth() : null)
            }
            unit={hours ? 'hours' : 'minutes'}
            selected={month}
            onPick={(m) => setMonth(m === month ? null : m)}
          />
        </Card>
        <Card
          title="By hour"
          meta={
            peak === null
              ? 'Local time'
              : `Peak · ${String(peak).padStart(2, '0')}:00–${String(peak + 1).padStart(2, '0')}:00`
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
  const minutes = Math.round(ms / 60000)
  const hours = Math.floor(minutes / 60)
  if (ms > 0 && ms < 60000)
    return (
      <>
        <Big>{Math.max(1, Math.floor(ms / 1000))}</Big>
        <Unit>sec</Unit>
      </>
    )
  return (
    <>
      {hours > 0 && (
        <span className="inline-flex items-baseline gap-1">
          <Big>{hours}</Big>
          <Unit>hr</Unit>
        </span>
      )}
      {(!hours || minutes % 60 > 0) && (
        <span className="inline-flex items-baseline gap-1">
          <Big>{minutes % 60}</Big>
          <Unit>min</Unit>
        </span>
      )}
    </>
  )
}

function RejectedBatches() {
  const batches = useStats((s) => s.rejected)
  if (!batches.length) return null
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(batches, null, 2)], {
        type: 'application/json',
      }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'astra-stats-rejected.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <p role="status" className="text-sm text-subtle">
      The server turned down {count(batches.length, 'batch', 'batches')} of
      listening, so they aren’t counted.
      <button
        type="button"
        className="ml-2 text-accent hover:underline"
        onClick={download}
      >
        Export
      </button>
    </p>
  )
}

function SyncButton() {
  const syncedAt = useStats((s) => s.syncedAt)
  const retry = useStats((s) => !!s.outbox)
  const time =
    syncedAt === null
      ? null
      : new Date(performance.timeOrigin + syncedAt).toLocaleTimeString('en-GB')
  const pending = usePendingStats()
  const rejected = useStats((s) => s.rejected.length)
  const uploading = useStats((s) => s.uploading)
  if (!pending && !uploading && rejected > 0) return null
  const synced = !pending
  const label = uploading
    ? 'Syncing'
    : synced
      ? 'Synced'
      : retry
        ? 'Retry sync'
        : 'Not synced'
  return (
    <button
      type="button"
      onClick={() => void flushStats()}
      disabled={synced || uploading}
      title={
        synced && time
          ? `Last synced ${time}`
          : uploading
            ? undefined
            : 'Sync now'
      }
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-subtle transition-colors enabled:hover:bg-overlay enabled:hover:text-text"
    >
      {uploading ? (
        <span
          aria-hidden
          className="size-3 rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin"
        />
      ) : synced ? (
        <CheckRegular size={15} aria-hidden className="text-accent" />
      ) : (
        <span aria-hidden className="size-2 rounded-full bg-gold" />
      )}
      {label}
    </button>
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

function Unit({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span className={cn('text-xs text-subtle @lg:text-sm', className)}>
      {children}
    </span>
  )
}

function StatsSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">Loading stats</span>
      <div className="grid grid-cols-2 gap-2.5 @lg:gap-3 @xl:grid-cols-4">
        {['Total time', 'Active days', 'Streak', 'Daily average'].map(
          (label) => (
            <Tile key={label} label={label}>
              <span className="stats-placeholder my-0.5 h-4.5 w-14 rounded-md bg-overlay @sm:h-5 @3xl:h-6.5" />
            </Tile>
          ),
        )}
      </div>
      <Card title="Daily listening">
        <div className="mt-4 mb-10 h-33 rounded-lg bg-overlay/40" />
      </Card>
      <div className="grid min-w-0 grid-cols-1 gap-5 @2xl:grid-cols-2">
        {['By month', 'By hour'].map((title) => (
          <Card key={title} title={title}>
            <div className="mt-5 h-35" />
          </Card>
        ))}
      </div>
      <Card title="Lessons" />
    </div>
  )
}
