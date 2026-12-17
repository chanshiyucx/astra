'use client'

import { PauseFilled } from '@mingcute/react/core-filled/pause'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { SkipForwardFilled } from '@mingcute/react/core-filled/skip-forward'
import { SkipPreviousFilled } from '@mingcute/react/core-filled/skip-previous'
import { RepeatOneRegular } from '@mingcute/react/core-regular/repeat-one'
import type { ReactNode } from 'react'
import type { PlayerControls } from '@/components/player/use-player'
import { FloatingTip } from '@/components/ui/floating-tip'
import { IconButton } from '@/components/ui/icon-button'
import { cn } from '@/lib/cn'
import type { LoopState } from '@/lib/playback'

export type PlayerBarBaseProps = {
  playing: boolean
  loopState: LoopState
  controls: PlayerControls
}

type TrackMarks = {
  band: { left: string; right: string } | null
  marker: string | null
  tip: { left: string; label: ReactNode } | null
}

const TIP_INSET = 36

export function PlayerShell({
  playing,
  loopState: { loop, pick },
  controls,
  band,
  marker,
  tip,
  status,
  children,
}: PlayerBarBaseProps &
  TrackMarks & {
    status: ReactNode
    children: ReactNode
  }) {
  const ranged = loop?.kind === 'range'
  const ab = rangeAction(ranged, pick !== null, controls)

  return (
    <div className="player-frame transition-colors immersive:hidden">
      {pick && (
        <span
          role="status"
          className="loop-hint tip absolute bottom-full left-3 z-20 mb-3"
        >
          {pick.a === null
            ? 'Choose the first sentence'
            : 'Choose the last sentence'}
        </span>
      )}
      {children}
      {tip && (
        <FloatingTip
          left={tip.left}
          inset={TIP_INSET}
          className="bottom-full z-30 mb-3 font-mono"
        >
          {tip.label}
        </FloatingTip>
      )}
      {marker !== null && (
        <div
          aria-hidden
          style={{ left: marker }}
          className="pointer-events-none absolute top-0 z-20 h-2.5 w-0.5 -translate-y-1/2 bg-accent"
        />
      )}
      {band && (
        <div
          aria-hidden
          style={band}
          className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-xs border-x-2 border-accent bg-accent/25"
        />
      )}
      <div className="mx-auto grid max-w-160 grid-cols-[1fr_auto_1fr] items-center">
        <div className="-ml-2 flex items-center gap-0.5 max-xs:gap-0">
          <IconButton
            active={ranged || pick !== null}
            aria-pressed={ranged}
            aria-label={ab.label}
            data-tip={ab.tip}
            data-tip-align="start"
            onClick={ab.onClick}
            className="size-10 font-mono text-xs font-bold md:size-8"
          >
            AB
          </IconButton>
          <IconButton
            active={loop?.kind === 'sentence'}
            aria-pressed={loop?.kind === 'sentence'}
            aria-label="Loop sentence"
            data-tip="Loop sentence · R"
            onClick={controls.toggleSentenceLoop}
            className="size-10 md:size-8"
          >
            <RepeatOneRegular size={18} aria-hidden />
          </IconButton>
        </div>

        <div className="flex items-center gap-1 max-xs:gap-0 md:gap-3.5">
          <SkipButton direction="prev" onClick={controls.prev} />
          <button
            type="button"
            onClick={controls.togglePlay}
            className="grid size-12 place-items-center rounded-full bg-accent text-surface shadow-card transition-transform duration-150 motion-safe:hover:scale-105 motion-safe:active:scale-95 md:size-10 dark:text-base"
            aria-label={playing ? 'Pause' : 'Play'}
            data-tip={`${playing ? 'Pause' : 'Play'} · Space`}
          >
            <PlayFilled
              size={20}
              aria-hidden
              className={cn(
                'col-start-1 row-start-1 transition duration-150',
                playing && 'scale-75 opacity-0',
              )}
            />
            <PauseFilled
              size={20}
              aria-hidden
              className={cn(
                'col-start-1 row-start-1 transition duration-150',
                !playing && 'scale-75 opacity-0',
              )}
            />
          </button>
          <SkipButton direction="next" onClick={controls.next} />
        </div>

        <span className="text-right font-mono text-2xs text-subtle md:text-xs">
          {status}
        </span>
      </div>
    </div>
  )
}

/** What the AB button does next: leave the range, stop choosing one, or start. */
function rangeAction(
  ranged: boolean,
  picking: boolean,
  { exitRange, pickRange }: PlayerControls,
) {
  if (ranged) {
    return {
      label: 'Exit A–B loop',
      tip: 'Exit A–B loop · Esc',
      onClick: exitRange,
    }
  }
  if (picking) {
    // A tip under the pointer would hide the hint.
    return { label: 'Cancel A–B loop', tip: undefined, onClick: exitRange }
  }
  return {
    label: 'Choose A–B loop',
    tip: 'A–B loop · A / B',
    onClick: pickRange,
  }
}

const SKIP = {
  prev: {
    label: 'Previous sentence',
    shortcut: '←',
    Icon: SkipPreviousFilled,
    nudge: 'motion-safe:group-hover:-translate-x-0.5',
  },
  next: {
    label: 'Next sentence',
    shortcut: '→',
    Icon: SkipForwardFilled,
    nudge: 'motion-safe:group-hover:translate-x-0.5',
  },
}

function SkipButton({
  direction,
  onClick,
}: {
  direction: keyof typeof SKIP
  onClick: () => void
}) {
  const { label, shortcut, Icon, nudge } = SKIP[direction]
  return (
    <button
      type="button"
      onClick={onClick}
      className="group grid size-10 place-items-center rounded-full text-text transition-colors hover:bg-overlay md:size-9"
      aria-label={label}
      data-tip={`${label} · ${shortcut}`}
    >
      <Icon
        size={20}
        aria-hidden
        className={cn(
          'transition-transform motion-safe:group-active:scale-90',
          nudge,
        )}
      />
    </button>
  )
}
