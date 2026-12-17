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

const SYNC_TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

const SYNC_LABELS = {
  uploading: 'Syncing',
  synced: 'Synced',
  retry: 'Retry sync',
  pending: 'Not synced',
}

type SyncState = keyof typeof SYNC_LABELS

function syncState(
  uploading: boolean,
  pending: boolean,
  retry: boolean,
): SyncState {
  if (uploading) return 'uploading'
  if (!pending) return 'synced'
  return retry ? 'retry' : 'pending'
}

function syncTitle(state: SyncState, syncedAt: number | null) {
  if (state === 'uploading') return undefined
  if (state !== 'synced') return 'Sync now'
  if (syncedAt === null) return undefined
  return `Last synced ${SYNC_TIME.format(new Date(performance.timeOrigin + syncedAt))}`
}

export function SyncButton() {
  const syncedAt = useStats((s) => s.syncedAt)
  const retry = useStats((s) => !!s.outbox)
  const pending = usePendingStats()
  const hasRejected = useStats((s) => s.rejected.length > 0)
  const uploading = useStats((s) => s.uploading)
  if (!pending && !uploading && hasRejected) return null

  const state = syncState(uploading, pending, retry)

  return (
    <button
      type="button"
      onClick={() => void flushStats()}
      disabled={state === 'synced' || state === 'uploading'}
      title={syncTitle(state, syncedAt)}
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-subtle transition-colors enabled:hover:bg-overlay enabled:hover:text-text"
    >
      <SyncIcon state={state} />
      {SYNC_LABELS[state]}
    </button>
  )
}

function SyncIcon({ state }: { state: SyncState }) {
  if (state === 'uploading') return <Spinner className="text-accent" />
  if (state === 'synced') {
    return <CheckRegular size={15} aria-hidden className="text-accent" />
  }
  return <span aria-hidden className="size-2 rounded-full bg-gold" />
}
