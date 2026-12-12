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
  type ReactNode,
  type RefObject,
} from 'react'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

/** The buttons, shared by the lesson page and the favorites page. */
type Controls = {
  /** Which loop is on: one sentence (R) or an A-B range. */
  loop: 'sentence' | 'range' | null
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onToggleLoop: () => void
  onExitRange: () => void
}

/**
 * Whether `audio` is playing, kept in step with its events. Read again on every subscribe: while
 * the page was hidden (Next keeps it mounted) nobody was listening, and the pause on leaving went unheard.
 */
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

/** The lesson page's bar: the audio's progress along the top edge, then the controls and the time. */
export function PlayerBar({
  audioRef,
  initialDuration,
  range,
  pendingA,
  onSeek,
  ...controls
}: Controls & {
  audioRef: RefObject<HTMLAudioElement | null>
  /** Seconds, shown until the audio metadata loads. */
  initialDuration: number
  /** The A-B range in ms, drawn on the progress bar. */
  range: { start: number; end: number } | null
  /** Where A is while waiting for B, in ms. */
  pendingA: number | null
  /** Move the playhead to `ms`, from the progress bar. */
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
  /** A time in ms as a position along the progress bar. */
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
      {/* A alone, waiting for B: a tick. */}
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

/** The favorites page's bar: one segment per sentence along the top edge, then the controls and the count. */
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
  /** The sentence at the cursor, by index. */
  current: number | null
  /** The A-B run, by index. */
  range: { first: number; last: number } | null
  /** Go to sentence `index`, from its segment. */
  onPick: (index: number) => void
}) {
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
        aria-hidden
        className="group/bar absolute inset-x-0 top-0 z-10 flex h-3 -translate-y-1/2 cursor-pointer items-center gap-px pointer-coarse:h-5"
      >
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            onClick={() => onPick(i)}
            className="flex h-full flex-1 items-center"
          >
            <span
              className={cn(
                'h-[3px] w-full rounded-[1px] transition-[height,background-color] group-hover/bar:h-[5px]',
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

/**
 * The bar under the text. `children` lie along the top edge in place of a border, with the A-B
 * `band` over them; below, one row: A-B, loop | prev, play, next | status. Phones sit it on the
 * base color.
 */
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
  /** The A-B range as a band across the top edge, bracketed at both ends. */
  band: { left: string; right: string } | null
  playing: boolean
  /** How to set an A-B loop, for the AB button's tooltip while none is on. */
  abHint: string
  /** The right end of the row: where playback is. */
  status: ReactNode
}) {
  return (
    <div className="relative shrink-0 bg-base px-4 py-2 md:bg-transparent md:px-10 md:py-3">
      {children}
      {band && (
        <div
          aria-hidden
          style={band}
          className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-[2px] border-x-2 border-accent bg-accent/25"
        />
      )}
      <div className="mx-auto grid max-w-[640px] grid-cols-[1fr_auto_1fr] items-center">
        {/* Ghost buttons like prev / next; accent while that loop is on. A-B is set from
            the text (select a passage) or with the A / B keys, so its button only ends it. */}
        {/* -ml-2: line the glyphs, not the button boxes, up with the text column. */}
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
