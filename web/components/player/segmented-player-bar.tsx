'use client'

import { useState, type KeyboardEvent } from 'react'
import {
  PlayerShell,
  type PlayerBarBaseProps,
} from '@/components/player/player-shell'
import { cn } from '@/lib/cn'
import { closestTarget, percent } from '@/lib/dom'

/** One segment per sentence, for a playlist that jumps between lessons. */
export function SegmentedPlayerBar({
  total,
  current,
  onPick,
  ...bar
}: PlayerBarBaseProps & {
  total: number
  current: number | null
  onPick: (index: number) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const segmentAt = (target: EventTarget) => {
    const segment = closestTarget(target, '[data-segment]')
    return segment ? Number(segment.dataset.segment) : null
  }
  const { loop, pick } = bar.loopState
  const pendingA = pick?.a ?? null
  const empty = total <= 0

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (empty) {
      return
    }
    const base = current ?? -1
    const target = {
      ArrowLeft: Math.max(0, base - 1),
      ArrowDown: Math.max(0, base - 1),
      ArrowRight: Math.min(total - 1, base + 1),
      ArrowUp: Math.min(total - 1, base + 1),
      Home: 0,
      End: total - 1,
    }[e.key]
    if (target !== undefined) {
      e.preventDefault()
      onPick(target)
    }
  }

  return (
    <PlayerShell
      {...bar}
      band={
        loop?.kind === 'range' && !empty
          ? {
              left: percent(loop.first / total),
              right: percent((total - 1 - loop.last) / total),
            }
          : null
      }
      marker={pendingA === null || empty ? null : percent(pendingA / total)}
      tip={
        hover === null || empty
          ? null
          : {
              left: percent((hover + 0.5) / total),
              label: `${hover + 1} / ${total}`,
            }
      }
      status={
        <>
          <span className="text-text">
            {current === null ? '–' : current + 1}
          </span>{' '}
          / {total}
        </>
      }
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={current === null ? 0 : current + 1}
        aria-valuetext={
          current === null
            ? 'No sentence selected'
            : `${current + 1} / ${total}`
        }
        onClick={(e) => {
          const segment = segmentAt(e.target)
          if (segment !== null) onPick(segment)
        }}
        onKeyDown={onKeyDown}
        onPointerMove={(e) => {
          if (e.pointerType !== 'touch') setHover(segmentAt(e.target))
        }}
        onPointerLeave={() => setHover(null)}
        className="group/bar absolute inset-x-0 top-0 z-10 flex h-3 -translate-y-1/2 cursor-pointer items-center gap-px outline-hidden pointer-coarse:h-5"
      >
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            data-segment={i}
            className="flex h-full flex-1 items-center"
          >
            <span
              className={cn(
                'h-0.75 w-full rounded-xs transition-[height,background-color] group-hover/bar:h-1.25 group-focus-visible/bar:h-1.25',
                i === hover || i === current
                  ? 'bg-accent'
                  : current !== null && i < current
                    ? 'bg-accent/60'
                    : 'bg-highlight-med',
              )}
            />
          </span>
        ))}
      </div>
    </PlayerShell>
  )
}
