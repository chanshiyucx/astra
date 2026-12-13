'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { memo } from 'react'
import { cn } from '@/lib/cn'

type Props = {
  active: boolean
  /** Passed back to `onClick`, so a list can share one stable handler. */
  value: number
  onClick: (value: number) => void
}

/** The inline badge after an explained sentence. */
export const ExplainMark = memo(function ExplainMark({
  active,
  value,
  onClick,
}: Props) {
  return (
    <button
      type="button"
      aria-label="Show explanation"
      aria-pressed={active}
      onClick={() => onClick(value)}
      className={cn(
        'mx-0.5 inline-grid size-5 -translate-y-1.5 cursor-pointer place-items-center rounded-md align-middle transition-colors select-none',
        active
          ? 'bg-iris text-surface dark:text-base'
          : 'text-iris hover:bg-iris/15',
      )}
    >
      <AIFilled size={12} aria-hidden />
    </button>
  )
})
