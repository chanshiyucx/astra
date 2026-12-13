'use client'

import type { IconProps } from '@mingcute/react'
import { PauseFilled } from '@mingcute/react/core-filled/pause'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { SkipForwardFilled } from '@mingcute/react/core-filled/skip-forward'
import { SkipPreviousFilled } from '@mingcute/react/core-filled/skip-previous'
import { RepeatOneRegular } from '@mingcute/react/core-regular/repeat-one'
import {
  useEffect,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { cn } from '@/lib/cn'
import { formatTime } from '@/lib/timeline'

type Controls = {
  loop: 'sentence' | 'range' | null
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onToggleLoop: () => void
  awaitingEnd: boolean
  onMarkA: () => void
  onMarkB: () => void
  onExitRange: () => void
}

export function PlayerBar({
  audioRef,
  initialDuration,
  range,
  pendingA,
  onSeek,
  ...controls
}: Controls & {
  audioRef: RefObject<HTMLAudioElement | null>
  playing: boolean
  initialDuration: number
  range: { start: number; end: number } | null
  pendingA: number | null
  onSeek: (ms: number) => void
}) {
  const [remaining, setRemaining] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)
  const [draft, setDraft] = useState<number | null>(null)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(initialDuration)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const ac = new AbortController()
    const sync = () => {
      setTime(audio.currentTime)
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration)
      }
    }
    for (const name of [
      'seeked',
      'timeupdate',
      'loadedmetadata',
      'durationchange',
    ]) {
      audio.addEventListener(name, sync, { signal: ac.signal })
    }
    queueMicrotask(() => {
      if (!ac.signal.aborted) {
        sync()
      }
    })
    return () => ac.abort()
  }, [audioRef])

  const position = Math.min(draft ?? time, duration || 0)
  const progress = duration > 0 ? (position / duration) * 100 : 0
  const at = (ms: number) =>
    duration > 0 ? `${Math.min((ms / 1000 / duration) * 100, 100)}%` : '0%'

  return (
    <PlayerShell
      band={
        range
          ? { left: at(range.start), right: `calc(100% - ${at(range.end)})` }
          : null
      }
      status={
        <button
          type="button"
          className="-mr-2 h-10 min-w-11 rounded-lg px-2 whitespace-nowrap transition-colors hover:bg-overlay hover:text-text"
          aria-label={remaining ? 'Show total time' : 'Show time left'}
          onClick={() => setRemaining(!remaining)}
        >
          <span className="text-text">{formatTime(position)}</span>
          <span className="max-xs:hidden"> / </span>
          <span className="max-xs:block">
            {remaining
              ? '−' + formatTime(Math.ceil(duration - position))
              : formatTime(duration)}
          </span>
        </button>
      }
      {...controls}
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
          const rect = e.currentTarget.getBoundingClientRect()
          if (rect.width <= 12) return
          setPreview(
            Math.min(
              1,
              Math.max(0, (e.clientX - rect.left - 6) / (rect.width - 12)),
            ) * duration,
          )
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
        style={{ '--progress': `${progress}%` } as CSSProperties}
        className="absolute inset-x-0 top-0 z-10 range-edge -translate-y-1/2"
        aria-label="Playback position"
        aria-valuetext={`${formatTime(position)} / ${formatTime(duration)}`}
      />
      {(draft ?? preview) !== null && (
        <span
          aria-hidden
          className="tip absolute bottom-full z-30 mb-3 -translate-x-1/2 font-mono"
          style={{
            left: `clamp(36px, ${at((draft ?? preview ?? 0) * 1000)}, 100% - 36px)`,
          }}
        >
          {formatTime(draft ?? preview ?? 0)}
        </span>
      )}
      {pendingA !== null && (
        <div
          aria-hidden
          style={{ left: at(pendingA) }}
          className="pointer-events-none absolute top-0 z-20 h-2.5 w-0.5 -translate-y-1/2 bg-accent"
        />
      )}
    </PlayerShell>
  )
}

export function SegmentedPlayerBar({
  playing,
  total,
  current,
  range,
  pendingA = null,
  onPick,
  ...controls
}: Controls & {
  playing: boolean
  total: number
  current: number | null
  range: { first: number; last: number } | null
  pendingA?: number | null
  onPick: (index: number) => void
}) {
  const [hover, setHover] = useState<number | null>(null)

  const onBarClick = (e: MouseEvent<HTMLDivElement>) => {
    const seg =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>('[data-segment]')
        : null
    if (seg) {
      onPick(Number(seg.dataset.segment))
    }
  }

  const onBarKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (total <= 0) {
      return
    }
    const base = current ?? -1
    let target: number | null = null
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      target = Math.max(0, base - 1)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      target = Math.min(total - 1, base + 1)
    } else if (e.key === 'Home') {
      target = 0
    } else if (e.key === 'End') {
      target = total - 1
    }
    if (target !== null) {
      e.preventDefault()
      onPick(target)
    }
  }

  return (
    <PlayerShell
      playing={playing}
      band={
        range && total > 0
          ? {
              left: `${(range.first / total) * 100}%`,
              right: `${((total - 1 - range.last) / total) * 100}%`,
            }
          : null
      }
      status={
        <>
          <span className="text-text">
            {current === null ? '–' : current + 1}
          </span>{' '}
          / {total}
        </>
      }
      {...controls}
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
        onClick={onBarClick}
        onKeyDown={onBarKeyDown}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return
          const seg =
            e.target instanceof Element
              ? e.target.closest<HTMLElement>('[data-segment]')
              : null
          setHover(seg ? Number(seg.dataset.segment) : null)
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
                i === hover
                  ? 'bg-accent'
                  : current !== null && i <= current
                    ? i < current
                      ? 'bg-accent/60'
                      : 'bg-accent'
                    : 'bg-highlight-med',
              )}
            />
          </span>
        ))}
      </div>
      {hover !== null && total > 0 && (
        <span
          aria-hidden
          className="tip absolute bottom-full z-30 mb-3 -translate-x-1/2 font-mono"
          style={{
            left: `clamp(36px, ${((hover + 0.5) / total) * 100}%, 100% - 36px)`,
          }}
        >
          {hover + 1} / {total}
        </span>
      )}
      {pendingA !== null && total > 0 && (
        <div
          aria-hidden
          style={{ left: `${(pendingA / total) * 100}%` }}
          className="pointer-events-none absolute top-0 z-20 h-2.5 w-0.5 -translate-y-1/2 bg-accent"
        />
      )}
    </PlayerShell>
  )
}

function PlayerShell({
  children,
  band,
  playing,
  loop,
  awaitingEnd,
  onMarkA,
  onMarkB,
  onTogglePlay,
  onPrevSentence,
  onNextSentence,
  onToggleLoop,
  onExitRange,
  status,
}: Controls & {
  children: ReactNode
  band: { left: string; right: string } | null
  playing: boolean
  status: ReactNode
}) {
  const rangeActive = loop === 'range'
  const abLabel = rangeActive
    ? 'Exit A–B loop'
    : awaitingEnd
      ? 'Set loop end B'
      : 'Set loop start A'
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
      {band && (
        <div
          aria-hidden
          style={band}
          className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-xs border-x-2 border-accent bg-accent/25"
        />
      )}
      <div className="mx-auto grid max-w-160 grid-cols-[1fr_auto_1fr] items-center">
        <div className="-ml-2 flex items-center gap-0.5 max-xs:gap-0">
          <button
            type="button"
            onClick={
              rangeActive ? onExitRange : awaitingEnd ? onMarkB : onMarkA
            }
            aria-pressed={rangeActive}
            aria-label={abLabel}
            data-tip={
              awaitingEnd
                ? undefined
                : rangeActive
                  ? 'Exit A–B loop · Esc'
                  : 'A–B loop · Set start A'
            }
            data-tip-align="start"
            className={cn(
              'grid size-10 place-items-center rounded-lg font-mono text-xs font-bold transition motion-safe:active:scale-90 md:size-8',
              rangeActive || awaitingEnd
                ? 'bg-accent/15 text-accent'
                : 'text-subtle hover:bg-overlay hover:text-text',
            )}
          >
            {awaitingEnd ? 'B' : 'AB'}
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={loop === 'sentence'}
            aria-label="Loop sentence"
            data-tip="Loop sentence · R"
            className={cn(
              'grid size-10 place-items-center rounded-lg transition motion-safe:active:scale-90 md:size-8',
              loop === 'sentence'
                ? 'bg-accent/15 text-accent'
                : 'text-subtle hover:bg-overlay hover:text-text',
            )}
          >
            <RepeatOneRegular size={18} aria-hidden />
          </button>
        </div>

        <div className="flex items-center gap-1 max-xs:gap-0 md:gap-3.5">
          <IconButton
            label="Previous sentence"
            shortcut="←"
            nudge="left"
            icon={SkipPreviousFilled}
            onClick={onPrevSentence}
          />
          <button
            type="button"
            onClick={onTogglePlay}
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
          <IconButton
            label="Next sentence"
            shortcut="→"
            nudge="right"
            icon={SkipForwardFilled}
            onClick={onNextSentence}
          />
        </div>

        <span className="text-right font-mono text-2xs text-subtle md:text-xs">
          {status}
        </span>
      </div>
    </div>
  )
}

function IconButton({
  label,
  shortcut,
  nudge,
  icon: Icon,
  onClick,
}: {
  label: string
  shortcut: string
  /** The way the icon leans on hover, toward where the button moves. */
  nudge: 'left' | 'right'
  icon: ComponentType<IconProps>
  onClick: () => void
}) {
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
          nudge === 'left'
            ? 'motion-safe:group-hover:-translate-x-0.5'
            : 'motion-safe:group-hover:translate-x-0.5',
        )}
      />
    </button>
  )
}
