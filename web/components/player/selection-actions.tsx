'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { SelectionMenu } from '@/components/player/use-sentence-selection'
import { cn } from '@/lib/cn'

export function SelectionActions({
  menu,
  allFavorited,
  onLoop,
  onFavorite,
  onExplain = null,
}: {
  menu: SelectionMenu
  allFavorited: boolean
  onLoop: () => void
  onFavorite: (() => void) | null
  onExplain?: (() => void) | null
}) {
  const pillRef = useRef<HTMLDivElement>(null)
  const hasFavorite = Boolean(onFavorite)
  const hasExplain = Boolean(onExplain)

  // Clamp by the pill's rendered width, before paint, so it stays inside the text column.
  useLayoutEffect(() => {
    const el = pillRef.current
    if (!el) return
    const pad = Math.min(el.offsetWidth / 2, menu.boxWidth / 2)
    const clamped = Math.min(Math.max(menu.x, pad), menu.boxWidth - pad)
    el.style.left = `${clamped}px`
  }, [menu.x, menu.boxWidth, allFavorited, hasFavorite, hasExplain])

  return (
    <div
      ref={pillRef}
      // Preserve the text selection.
      onPointerDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: menu.x, top: menu.y }}
      className={cn(
        'selection-menu absolute z-20 flex h-9 -translate-x-1/2 items-center divide-x divide-surface/30 overflow-hidden rounded-full bg-accent text-xs font-medium whitespace-nowrap text-surface shadow-card select-none md:h-8 dark:divide-base/30 dark:text-base',
        menu.above && '-translate-y-full',
      )}
    >
      <SelectionButton onClick={onLoop}>
        <RepeatRegular size={14} aria-hidden />
        Loop
      </SelectionButton>
      {onFavorite && (
        <SelectionButton onClick={onFavorite}>
          {allFavorited ? (
            <StarFilled size={14} aria-hidden />
          ) : (
            <StarRegular size={14} aria-hidden />
          )}
          {allFavorited ? 'Unfavorite' : 'Favorite'}
        </SelectionButton>
      )}
      {onExplain && (
        <SelectionButton onClick={onExplain}>
          <AIFilled size={14} aria-hidden />
          Explain
        </SelectionButton>
      )}
    </div>
  )
}

function SelectionButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={() => {
        onClick()
        document.getSelection()?.removeAllRanges()
      }}
      className="flex h-full items-center gap-1.5 px-3 transition-colors hover:bg-surface/15 active:bg-surface/25 dark:hover:bg-base/15 dark:active:bg-base/25"
    >
      {children}
    </button>
  )
}
