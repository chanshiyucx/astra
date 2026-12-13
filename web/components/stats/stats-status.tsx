'use client'

import { CheckRegular } from '@mingcute/react/core-regular/check'
import { Spinner } from '@/components/ui/spinner'
import { count } from '@/lib/plural'
import { flushStats, usePendingStats, useStats } from '@/lib/stats/recorder'

export function RejectedBatches() {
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
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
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

export function SyncButton() {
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
        <Spinner className="text-accent" />
      ) : synced ? (
        <CheckRegular size={15} aria-hidden className="text-accent" />
      ) : (
        <span aria-hidden className="size-2 rounded-full bg-gold" />
      )}
      {label}
    </button>
  )
}
