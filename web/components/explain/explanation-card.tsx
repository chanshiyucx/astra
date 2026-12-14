'use client'

import { useImperativeHandle, type Ref } from 'react'
import { ExplainBody, ExplainLoading } from '@/components/explain/explain-body'
import { ExplanationActions } from '@/components/explain/explanation-actions'
import type { ExplainRequestState } from '@/components/explain/use-explanations'
import { cn } from '@/lib/cn'
import type { ExplanationEntry } from '@/lib/explain/model'

const SAVED_DATE = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
})

function savedLabel(entry: ExplanationEntry) {
  return `Explained ${SAVED_DATE.format(new Date(entry.at))}`
}

export function ExplanationCard({
  entry,
  request,
  canExplain,
  onExplain,
  onDelete,
  onDismiss,
  dismissRef,
}: {
  entry: ExplanationEntry | undefined
  request: ExplainRequestState | undefined
  canExplain: boolean
  onExplain: () => void
  onDelete: () => void
  onDismiss: () => void
  dismissRef: Ref<() => void>
}) {
  // Only a mounted card should consume Escape, including while a request is pending.
  useImperativeHandle(dismissRef, () => onDismiss, [onDismiss])
  const loading = request?.status === 'loading'
  return (
    <div className="explain-panel mt-1 mb-5 rounded-2xl border border-highlight-med/70 bg-base px-4 pt-4 pb-1.5 transition-colors md:px-5">
      {loading ? (
        <ExplainLoading />
      ) : (
        entry && <ExplainBody result={entry.result} />
      )}
      <div
        className={cn(
          'flex min-h-9 items-center gap-2 text-2xs text-subtle xl:min-h-8',
          (loading || entry) && 'mt-4 border-t border-highlight-med pt-1.5',
        )}
      >
        {request?.status === 'error' ? (
          <p
            role="alert"
            className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-love"
          >
            {request.message}
            {!request.deleting && (
              <button
                type="button"
                onClick={onExplain}
                className="rounded-md px-1.5 py-0.5 text-text underline decoration-highlight-high underline-offset-3 transition hover:bg-overlay"
              >
                Try again
              </button>
            )}
            {!entry && (
              <button
                type="button"
                onClick={onDismiss}
                className="ml-auto rounded-md px-1.5 py-0.5 text-subtle transition hover:bg-overlay hover:text-text"
              >
                Dismiss
              </button>
            )}
          </p>
        ) : (
          <p className="flex-1">{entry && savedLabel(entry)}</p>
        )}
        {!loading && entry && (
          <div className="-mr-2 flex items-center gap-0.5">
            <ExplanationActions
              deleting={request?.status === 'deleting'}
              canExplain={canExplain}
              onRegenerate={onExplain}
              onDelete={onDelete}
            />
          </div>
        )}
      </div>
    </div>
  )
}
