'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { cn } from '@/lib/cn'

/** The inline badge after an explained sentence. */
export function ExplainMark({
  active,
  onClick,
}: {
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label="Show explanation"
      aria-pressed={active}
      onClick={onClick}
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
}
