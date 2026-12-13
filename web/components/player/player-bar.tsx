'use client'

import { PauseFilled } from '@mingcute/react/core-filled/pause'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { SkipForwardFilled } from '@mingcute/react/core-filled/skip-forward'
import { SkipPreviousFilled } from '@mingcute/react/core-filled/skip-previous'
import { RepeatOneRegular } from '@mingcute/react/core-regular/repeat-one'
import {
  useEffect,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import type { PlayerControls } from '@/components/player/use-player'
import { cn } from '@/lib/cn'
import { closestTarget, insetLeft, listen, percent } from '@/lib/dom'
import type { LoopState } from '@/lib/playback'
import { formatTime, type SentenceSpan } from '@/lib/timeline'

type BarProps = {
  playing: boolean
  loopState: LoopState
  controls: PlayerControls
}

/** What the track overlays: the A–B band, the pending A marker, and a hover tip. */
type TrackMarks = {
  band: { left: string; right: string } | null
  marker: string | null
  tip: { left: string; label: ReactNode } | null
}

const TIP_INSET = 36

/** A continuous scrubber over one lesson's audio. */
export function PlayerBar({
  audioRef,
  initialDuration,
  spans,
  onSeek,
  ...bar
}: BarProps & {
  audioRef: RefObject<HTMLAudioElement | null>
  initialDuration: number
  spans: SentenceSpan[]
  onSeek: (ms: number) => void
}) {
  const [preview, setPreview] = useState<number | null>(null)
  const [draft, setDraft] = useState<number | null>(null)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(initialDuration)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const sync = () => {
      setTime(audio.currentTime)
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration)
      }
    }
    const ac = new AbortController()
    listen(
      audio,
      {
        seeked: sync,
        timeupdate: sync,
        loadedmetadata: sync,
        durationchange: sync,
      },
      ac.signal,
    )
    queueMicrotask(() => {
      if (!ac.signal.aborted) {
        sync()
      }
    })
    return () => ac.abort()
  }, [audioRef])

  const position = Math.min(draft ?? time, duration || 0)
  const scrub = draft ?? preview
  const at = (seconds: number) =>
    duration > 0 ? percent(Math.min(seconds / duration, 1)) : '0%'
  const { loop, pendingA } = bar.loopState
  const range =
    loop?.kind === 'range'
      ? { start: spans[loop.first].start, end: spans[loop.last].end }
      : null

  return (
    <PlayerShell
      {...bar}
      band={
        range && {
          left: at(range.start / 1000),
          right: `calc(100% - ${at(range.end / 1000)})`,
        }
      }
      marker={pendingA === null ? null : at(spans[pendingA].start / 1000)}
      tip={
        scrub === null ? null : { left: at(scrub), label: formatTime(scrub) }
      }
      status={
        <span className="whitespace-nowrap">
          <span className="text-text">{formatTime(position)}</span>
          <span className="max-xs:hidden"> / </span>
          <span className="max-xs:block">{formatTime(duration)}</span>
        </span>
      }
    >
      <input
        type="range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={position}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDraft(position)
          setPreview(null)
        }}
        onPointerMove={(e) => {
          if (draft !== null || e.pointerType === 'touch' || duration <= 0)
            return
          // The thumb's 6px radius keeps its center off the track's ends.
          const rect = e.currentTarget.getBoundingClientRect()
          if (rect.width <= 12) return
          const fraction = (e.clientX - rect.left - 6) / (rect.width - 12)
          setPreview(Math.min(1, Math.max(0, fraction)) * duration)
        }}
        onPointerLeave={() => setPreview(null)}
        onPointerCancel={() => setDraft(null)}
        onLostPointerCapture={() => setDraft(null)}
        onPointerUp={(e) => {
          if (draft === null) return
          const value = e.currentTarget.valueAsNumber
          setDraft(null)
          setTime(value)
          onSeek(value * 1000)
        }}
        onChange={(e) => {
          if (draft !== null) setDraft(e.target.valueAsNumber)
          else onSeek(e.target.valueAsNumber * 1000)
        }}
        style={{ '--progress': at(position) } as CSSProperties}
        className="absolute inset-x-0 top-0 z-10 range-edge -translate-y-1/2"
        aria-label="Playback position"
        aria-valuetext={`${formatTime(position)} / ${formatTime(duration)}`}
      />
    </PlayerShell>
  )
}

/** One segment per sentence, for a playlist that jumps between lessons. */
export function SegmentedPlayerBar({
  total,
  current,
  onPick,
  ...bar
}: BarProps & {
  total: number
  current: number | null
  onPick: (index: number) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const segmentAt = (target: EventTarget) => {
    const segment = closestTarget(target, '[data-segment]')
    return segment ? Number(segment.dataset.segment) : null
  }
  const { loop, pendingA } = bar.loopState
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

function PlayerShell({
  playing,
  loopState: { loop, pendingA },
  controls,
  band,
  marker,
  tip,
  status,
  children,
}: BarProps &
  TrackMarks & {
    status: ReactNode
    children: ReactNode
  }) {
  const ranged = loop?.kind === 'range'
  const awaitingEnd = pendingA !== null
  const ab = ranged
    ? {
        label: 'Exit A–B loop',
        tip: 'Exit A–B loop · Esc',
        onClick: controls.exitRange,
      }
    : awaitingEnd
      ? { label: 'Set loop end B', tip: undefined, onClick: controls.markB }
      : {
          label: 'Set loop start A',
          tip: 'A–B loop · Set start A',
          onClick: controls.markA,
        }

  return (
    <div className="player-frame transition-colors">
      {awaitingEnd && (
        <span
          role="status"
          className="loop-hint tip absolute bottom-full left-3 z-20 mb-3"
        >
          A is set · press B to set the end
        </span>
      )}
      {children}
      {tip && (
        <span
          aria-hidden
          className="tip absolute bottom-full z-30 mb-3 -translate-x-1/2 font-mono"
          style={{ left: insetLeft(tip.left, TIP_INSET) }}
        >
          {tip.label}
        </span>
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
          <LoopButton
            active={ranged || awaitingEnd}
            aria-pressed={ranged}
            aria-label={ab.label}
            data-tip={ab.tip}
            data-tip-align="start"
            onClick={ab.onClick}
            className="font-mono text-xs font-bold"
          >
            {awaitingEnd ? 'B' : 'AB'}
          </LoopButton>
          <LoopButton
            active={loop?.kind === 'sentence'}
            aria-pressed={loop?.kind === 'sentence'}
            aria-label="Loop sentence"
            data-tip="Loop sentence · R"
            onClick={controls.toggleSentenceLoop}
          >
            <RepeatOneRegular size={18} aria-hidden />
          </LoopButton>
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

function LoopButton({
  active,
  className,
  ...props
}: ComponentProps<'button'> & { active: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'grid size-10 place-items-center rounded-lg transition motion-safe:active:scale-90 md:size-8',
        active
          ? 'bg-accent/15 text-accent'
          : 'text-subtle hover:bg-overlay hover:text-text',
        className,
      )}
    />
  )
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
