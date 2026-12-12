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
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

type Controls = {
  loop: 'sentence' | 'range' | null
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onToggleLoop: () => void
  onExitRange: () => void
}

export function usePlaying(audioRef: RefObject<HTMLAudioElement | null>) {
  return useSyncExternalStore(
    (onChange) => {
      const audio = audioRef.current
      if (!audio) {
        return () => {}
      }
      const ac = new AbortController()
      for (const ev of ['play', 'pause', 'ended', 'emptied']) {
        audio.addEventListener(ev, onChange, { signal: ac.signal })
      }
      return () => ac.abort()
    },
    () => audioRef.current !== null && !audioRef.current.paused,
    () => false,
  )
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
  initialDuration: number
  range: { start: number; end: number } | null
  pendingA: number | null
  onSeek: (ms: number) => void
}) {
  const playing = usePlaying(audioRef)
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
    const events = ['seeked', 'timeupdate', 'loadedmetadata', 'durationchange']
    events.forEach((name) => audio.addEventListener(name, sync))
    queueMicrotask(sync)
    return () => events.forEach((name) => audio.removeEventListener(name, sync))
  }, [audioRef])

  const position = Math.min(time, duration || 0)
  const progress = duration > 0 ? (position / duration) * 100 : 0
  const at = (ms: number) =>
    duration > 0 ? `${Math.min((ms / 1000 / duration) * 100, 100)}%` : '0%'

  return (
    <PlayerShell
      playing={playing}
      abHint="在正文中选中一段，或按 A、B 设置起点和终点"
      band={
        range
          ? { left: at(range.start), right: `calc(100% - ${at(range.end)})` }
          : null
      }
      status={
        <>
          <span className="text-text">{formatTime(position)}</span> /{' '}
          {formatTime(duration)}
        </>
      }
      {...controls}
    >
      <input
        type="range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={position}
        onChange={(e) => onSeek(Number(e.target.value) * 1000)}
        style={{ '--progress': `${progress}%` } as CSSProperties}
        className="absolute inset-x-0 top-0 z-10 range-edge -translate-y-1/2"
        aria-label="播放进度"
        aria-valuetext={`${formatTime(position)} / ${formatTime(duration)}`}
      />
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
  onPick,
  ...controls
}: Controls & {
  playing: boolean
  total: number
  current: number | null
  range: { first: number; last: number } | null
  onPick: (index: number) => void
}) {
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
      abHint="选中几句，或按 A、B 设置起点和终点"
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
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={current === null ? 0 : current + 1}
        aria-valuetext={
          current === null ? '尚未选择句子' : `${current + 1} / ${total}`
        }
        onClick={onBarClick}
        onKeyDown={onBarKeyDown}
        className="group/bar absolute inset-x-0 top-0 z-10 flex h-3 -translate-y-1/2 cursor-pointer items-center gap-px outline-none pointer-coarse:h-5"
      >
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            data-segment={i}
            className="flex h-full flex-1 items-center"
          >
            <span
              className={cn(
                'h-0.75 w-full rounded-[1px] transition-[height,background-color] group-hover/bar:h-1.25 group-focus-visible/bar:h-1.25',
                current !== null && i <= current
                  ? i < current
                    ? 'bg-accent/60'
                    : 'bg-accent'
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
  children,
  band,
  playing,
  loop,
  abHint,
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
  abHint: string
  status: ReactNode
}) {
  return (
    <div className="relative shrink-0 bg-base px-4 py-2 md:bg-transparent md:px-10 md:py-3">
      {children}
      {band && (
        <div
          aria-hidden
          style={band}
          className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-xs border-x-2 border-accent bg-accent/25"
        />
      )}
      <div className="mx-auto grid max-w-160 grid-cols-[1fr_auto_1fr] items-center">
        <div className="-ml-2 flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => loop === 'range' && onExitRange()}
            aria-pressed={loop === 'range'}
            aria-disabled={loop !== 'range'}
            aria-label="AB 循环"
            title={
              loop === 'range' ? '退出 AB 循环 (Esc)' : `AB 循环：${abHint}`
            }
            className={cn(
              'grid size-9 place-items-center rounded-lg font-mono text-xs font-bold transition-colors md:size-8',
              loop === 'range'
                ? 'bg-accent/15 text-accent'
                : 'cursor-default text-muted',
            )}
          >
            AB
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={loop === 'sentence'}
            aria-label="单句循环"
            title="单句循环 (R)"
            className={cn(
              'grid size-9 place-items-center rounded-lg transition-colors md:size-8',
              loop === 'sentence'
                ? 'bg-accent/15 text-accent'
                : 'text-subtle hover:bg-overlay hover:text-text',
            )}
          >
            <RepeatOneRegular size={18} aria-hidden />
          </button>
        </div>

        <div className="flex items-center gap-1 md:gap-3.5">
          <IconButton
            label="上一句"
            shortcut="←"
            icon={SkipPreviousFilled}
            onClick={onPrevSentence}
          />
          <button
            type="button"
            onClick={onTogglePlay}
            className="grid size-11 place-items-center rounded-full bg-accent text-surface shadow-card transition-opacity hover:opacity-90 md:size-10 dark:text-base"
            aria-label={playing ? '暂停' : '播放'}
            title={`${playing ? '暂停' : '播放'} (空格)`}
          >
            {playing ? (
              <PauseFilled size={20} aria-hidden />
            ) : (
              <PlayFilled size={20} aria-hidden />
            )}
          </button>
          <IconButton
            label="下一句"
            shortcut="→"
            icon={SkipForwardFilled}
            onClick={onNextSentence}
          />
        </div>

        <span className="text-right font-mono text-[11px] text-subtle md:text-xs">
          {status}
        </span>
      </div>
    </div>
  )
}

function IconButton({
  label,
  shortcut,
  icon: Icon,
  onClick,
}: {
  label: string
  shortcut: string
  icon: ComponentType<IconProps>
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="grid size-10 place-items-center rounded-full text-text transition-colors hover:bg-overlay md:size-9"
      aria-label={label}
      title={`${label} (${shortcut})`}
    >
      <Icon size={20} aria-hidden />
    </button>
  )
}
