'use client'

import { LeftRegular } from '@mingcute/react/core-regular/left'
import { RightRegular } from '@mingcute/react/core-regular/right'
import { useEffect, useState, type ReactNode } from 'react'
import { useNav } from '@/components/shell/nav'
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
      aria-label="返回学习"
      title="返回学习"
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
            <h1 className="text-[26px] leading-tight font-bold max-md:hidden">
              学习统计
            </h1>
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
    <>
      <div className="mx-auto w-full max-w-240 px-4 pt-5 md:px-10 md:pt-9">
        <StatsBack />
      </div>
      {status === 'off' ? (
        <Notice>这个网站没有开启学习统计。</Notice>
      ) : (
        <Notice>统计没有加载出来，请刷新再试。</Notice>
      )}
    </>
  )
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
  const [today] = useState(() => new Date())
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
              {year} 年
            </span>
          ) : (
            <div
              role="group"
              aria-label="选择年份"
              className="flex items-center gap-0.5 rounded-[11px] bg-overlay p-0.75"
            >
              <YearButton
                label="上一年"
                year={prevYear}
                onPick={chooseYear}
                icon={<LeftRegular size={16} aria-hidden />}
              />
              <span className="min-w-14 text-center font-mono text-[13px] font-bold">
                {year}
              </span>
              <YearButton
                label="下一年"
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
      <div className="grid grid-cols-2 gap-2.5 @min-[480px]:gap-3 @min-[590px]:grid-cols-4">
        <Tile label="累计听力">
          <Duration ms={summary.totalMs} />
        </Tile>
        <Tile label="听力天数">
          <Big>{summary.activeDays}</Big>
          <Unit>天</Unit>
        </Tile>
        <Tile
          label={year === today.getFullYear() ? '连续天数' : '最长连续'}
          badge={
            year === today.getFullYear() && summary.longest > 0 ? (
              <span
                title={`${year} 年最长连续 ${summary.longest} 天`}
                className="rounded-full bg-accent/8 px-1.5 py-0.5 text-[10px] whitespace-nowrap text-subtle"
              >
                最长 {summary.longest} 天
              </span>
            ) : null
          }
        >
          <Big className="text-accent">
            {year === today.getFullYear() ? streak : summary.longest}
          </Big>
          <Unit>天</Unit>
        </Tile>
        <Tile label="日均听力">
          <Duration ms={summary.avgMs} />
        </Tile>
      </div>

      <Heatmap
        key={`${year}-${month}`}
        summary={summary}
        today={today}
        month={month}
        onMonth={setMonth}
        title={`${year} 年的每一天`}
        meta={`${summary.activeDays} 天 · ${formatDuration(summary.totalMs)}`}
      />

      <div
        key={year}
        className="grid min-w-0 grid-cols-1 gap-5 @min-[650px]:grid-cols-2"
      >
        <Card title="每月时长" meta={hours ? '单位 · 小时' : '单位 · 分钟'}>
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
          title="听力时段"
          meta={
            peak === null
              ? '按当地时间'
              : `听得最多 · ${String(peak).padStart(2, '0')}:00–${String(peak + 1).padStart(2, '0')}:00`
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
        <Unit>秒</Unit>
      </>
    )
  return (
    <>
      {hours > 0 && (
        <span className="inline-flex items-baseline gap-1">
          <Big>{hours}</Big>
          <Unit>小时</Unit>
        </span>
      )}
      {(!hours || minutes % 60 > 0) && (
        <span className="inline-flex items-baseline gap-1">
          <Big>{minutes % 60}</Big>
          <Unit>{hours ? '分' : '分钟'}</Unit>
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
      {batches.length} 批听力记录被服务器拒收，未计入统计。
      <button
        type="button"
        className="ml-2 text-accent hover:underline"
        onClick={download}
      >
        导出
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
      : new Date(performance.timeOrigin + syncedAt).toLocaleTimeString('zh-CN')
  const pending = usePendingStats()
  const rejected = useStats((s) => s.rejected.length)
  const uploading = useStats((s) => s.uploading)
  if (!pending && !uploading && rejected > 0) return null
  const synced = !pending
  const label = uploading
    ? '同步中'
    : synced
      ? '已同步'
      : retry
        ? '重试同步'
        : '待同步'
  return (
    <button
      type="button"
      onClick={() => void flushStats()}
      disabled={synced || uploading}
      title={
        synced && time
          ? `上次同步 · ${time}`
          : uploading
            ? undefined
            : '立即同步'
      }
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-1 text-xs text-subtle enabled:hover:text-text"
    >
      {uploading ? (
        <span
          aria-hidden
          className="size-3 rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin"
        />
      ) : synced ? (
        <svg
          aria-hidden
          className="text-accent"
          width="15"
          height="15"
          viewBox="0 0 16 16"
          stroke="currentColor"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        >
          <path d="m3 8 3 3 7-7" />
        </svg>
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
    <div className="flex min-w-0 flex-col gap-2.5 rounded-[14px] bg-base px-3 py-4 @min-[370px]:px-4 @min-[740px]:px-5">
      <span className="flex min-h-5 flex-wrap items-center justify-between gap-1">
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
      key={String(children)}
      className={cn(
        'stats-number font-mono text-[22px] leading-none font-bold tracking-tight @min-[360px]:text-2xl @min-[740px]:text-[30px]',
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
    <span
      className={cn('text-xs text-subtle @min-[480px]:text-[13px]', className)}
    >
      {children}
    </span>
  )
}

function StatsSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">正在加载学习统计</span>
      <div className="grid grid-cols-2 gap-2.5 @min-[480px]:gap-3 @min-[590px]:grid-cols-4">
        {['累计听力', '听力天数', '连续天数', '日均听力'].map((label) => (
          <Tile key={label} label={label}>
            <span className="stats-placeholder my-0.5 h-[18px] w-14 rounded-md bg-overlay @min-[360px]:h-5 @min-[480px]:h-[21px] @min-[740px]:h-[26px]" />
          </Tile>
        ))}
      </div>
      <Card title="每日听力">
        <div className="mt-4 mb-10 h-[131px] rounded-lg bg-overlay/40 @min-[726px]:@max-[867px]:h-[117px]" />
      </Card>
      <div className="grid min-w-0 grid-cols-1 gap-5 @min-[650px]:grid-cols-2">
        {['每月时长', '听力时段'].map((title) => (
          <Card key={title} title={title}>
            <div className="mt-5 h-[140.5px]" />
          </Card>
        ))}
      </div>
      <Card title="课程投入" />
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
