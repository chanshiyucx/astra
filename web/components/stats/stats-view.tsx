'use client'

import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { useEffect, useState, type ReactNode } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { TokenUnlock } from '@/components/favorites/token-unlock'
import { Bars } from '@/components/stats/bars'
import { Card } from '@/components/stats/card'
import { Heatmap } from '@/components/stats/heatmap'
import {
  LessonTable,
  type CatalogLesson,
} from '@/components/stats/lesson-table'
import { cn } from '@/lib/cn'
import {
  flushStats,
  refreshStats,
  useStats,
  useStatsData,
  useSynced,
} from '@/lib/stats/recorder'
import {
  currentStreak,
  formatDuration,
  statsYears,
  summarizeYear,
} from '@/lib/stats/summary'

export function StatsView({ catalog }: { catalog: CatalogLesson[] }) {
  const status = useStats((s) => s.status)
  const { tryToken } = useFavoritesContext()

  if (status === 'off') {
    return <Notice>这个网站没有开启学习统计。</Notice>
  }
  if (status === 'locked') {
    return (
      <div className="flex flex-1 items-center justify-center px-6 pb-16">
        <TokenUnlock onSubmit={tryToken} />
      </div>
    )
  }
  if (status === 'error') {
    return <Notice>统计没有加载出来，请刷新再试。</Notice>
  }
  return status === 'ready' ? (
    <StatsReady catalog={catalog} />
  ) : (
    <StatsSkeleton />
  )
}

function StatsReady({ catalog }: { catalog: CatalogLesson[] }) {
  // Sentence counts are worked out on the server, so bring them up to date.
  useEffect(() => {
    const controller = new AbortController()
    void refreshStats(controller.signal)
    return () => controller.abort()
  }, [])

  const data = useStatsData()
  const summaries = useStats((s) => s.lessons)
  const [today] = useState(() => new Date())
  const years = statsYears(data, today)
  const [year, setYear] = useState(today.getFullYear())
  const summary = summarizeYear(data, year, today)
  const streak = currentStreak(data, today)
  const minutes = Math.round(summary.totalMs / 60000)

  const index = years.indexOf(year)
  const prevYear = index > 0 ? years[index - 1] : null
  const nextYear = index < years.length - 1 ? years[index + 1] : null

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-240 flex-col gap-6 px-4 pt-5 pb-12 md:px-10 md:pt-9 md:pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <h1 className="text-[26px] leading-tight font-bold max-md:hidden">
            学习统计
          </h1>
          <div className="flex flex-wrap items-center gap-2.5">
            <SyncButton />
            <div
              role="group"
              aria-label="选择年份"
              className="flex items-center gap-0.5 rounded-[11px] bg-overlay p-0.75"
            >
              <YearButton
                label="上一年"
                year={prevYear}
                onPick={setYear}
                icon={<LeftRegular size={16} aria-hidden />}
              />
              <span className="min-w-14 text-center font-mono text-[13px] font-bold">
                {year}
              </span>
              <YearButton
                label="下一年"
                year={nextYear}
                onPick={setYear}
                icon={<RightRegular size={16} aria-hidden />}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
          <Tile label="累计听力">
            <Big>{Math.floor(minutes / 60)}</Big>
            <Unit className="mr-1">小时</Unit>
            <Big>{minutes % 60}</Big>
            <Unit>分</Unit>
          </Tile>
          <Tile label="听力天数">
            <Big>{summary.activeDays}</Big>
            <Unit>天</Unit>
          </Tile>
          <Tile
            label="连续天数"
            badge={
              <span
                title={`${year} 年最长连续 ${summary.longest} 天`}
                className="-my-0.5 inline-flex h-5 items-center gap-1 rounded-full bg-overlay px-2 text-[11px] whitespace-nowrap text-subtle"
              >
                最长
                <b className="font-mono text-text">{summary.longest}</b>
              </span>
            }
          >
            <Big className="text-accent">{streak}</Big>
            <Unit>天</Unit>
          </Tile>
          <Tile label="日均时长">
            <Big>{Math.round(summary.avgMs / 60000)}</Big>
            <Unit>分钟</Unit>
          </Tile>
        </div>

        <Heatmap
          key={year}
          summary={summary}
          today={today}
          title={`${year} 年的每一天`}
          meta={`${summary.activeDays} 天 · ${formatDuration(summary.totalMs)}`}
        />

        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-5">
          <Card title="每月时长" meta="单位：小时">
            <Bars
              values={summary.months}
              highlight={year === today.getFullYear() ? today.getMonth() : null}
              labels={summary.months.map((_, m) => String(m + 1))}
              describe={(ms, m) => `${m + 1} 月：${formatDuration(ms)}`}
              showValues
            />
          </Card>
          <Card title="每日时段" meta="按播放时的钟点">
            <Bars
              values={summary.hours}
              highlight={peakOf(summary.hours)}
              labels={['0', '6', '12', '18', '24']}
              describe={(ms, h) => `${h}–${h + 1} 点：${formatDuration(ms)}`}
              gap="gap-0.75"
            />
          </Card>
        </div>

        <LessonTable catalog={catalog} data={data} summaries={summaries} />
      </div>
    </div>
  )
}

function SyncButton() {
  const synced = useSynced()
  const uploading = useStats((s) => s.uploading)
  const label = uploading ? '同步中' : synced ? '已同步' : '待同步'
  return (
    <button
      type="button"
      onClick={() => void flushStats()}
      disabled={synced || uploading}
      title={synced || uploading ? undefined : '立即同步'}
      className="inline-flex h-8 items-center gap-1.75 rounded-full bg-base px-3 text-xs text-subtle enabled:hover:text-text"
    >
      <span
        aria-hidden
        className={cn(
          'size-1.75 rounded-full',
          synced && !uploading ? 'bg-pine' : 'bg-gold',
          uploading && 'motion-safe:animate-pulse',
        )}
      />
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
      className="grid h-8.5 w-9 place-items-center rounded-lg text-text transition hover:enabled:bg-surface disabled:opacity-35"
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
    <div className="flex flex-col gap-2.5 rounded-[14px] bg-base px-5 py-4.5">
      <span className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] text-subtle">{label}</span>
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
      className={cn(
        'font-mono text-2xl leading-none font-bold tracking-tight md:text-[30px]',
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
    <span className={cn('text-[13px] text-subtle', className)}>{children}</span>
  )
}

function StatsSkeleton() {
  return (
    <div
      aria-hidden
      className="mx-auto flex w-full max-w-240 flex-col gap-6 px-4 pt-5 motion-safe:animate-pulse md:px-10 md:pt-9"
    >
      <div className="h-8 w-40 rounded bg-overlay max-md:hidden" />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-25 rounded-[14px] bg-overlay" />
        ))}
      </div>
      <div className="h-60 rounded-2xl bg-overlay" />
    </div>
  )
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-subtle">
      <div>{children}</div>
    </div>
  )
}
