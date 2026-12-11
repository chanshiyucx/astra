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
  type ReactNode,
  type RefObject,
} from 'react'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

/** The buttons, shared by the lesson page and the favorites page. */
type ControlsProps = {
  playing: boolean
  /** Which loop is on: one sentence (R) or an A-B range. */
  loop: 'sentence' | 'range' | null
  /** How to set an A-B loop, for the AB button's tooltip while none is on. */
  abHint: string
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onToggleLoop: () => void
  onExitRange: () => void
  /** The right end of the row: where playback is. */
  status: ReactNode
}

type Props = Omit<ControlsProps, 'playing' | 'status' | 'abHint'> & {
  audioRef: RefObject<HTMLAudioElement | null>
  /** Seconds, shown until the audio metadata loads. */
  initialDuration: number
  /** The A-B range in ms, drawn on the progress bar. */
  range: { start: number; end: number } | null
  /** Where A is while waiting for B, in ms. */
  pendingA: number | null
  /** Move the playhead to `ms`, from the progress bar. */
  onSeek: (ms: number) => void
}

/** Whether `audio` is playing, kept in step with its events. */
export function usePlaying(audioRef: RefObject<HTMLAudioElement | null>) {
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const sync = () => setPlaying(!audio.paused)
    const events = ['play', 'pause', 'ended', 'emptied']
    events.forEach((name) => audio.addEventListener(name, sync))
    // Read it now too: while the page was hidden (Next keeps it mounted) nobody was listening,
    // and the pause on leaving went unheard.
    queueMicrotask(sync)
    return () => events.forEach((name) => audio.removeEventListener(name, sync))
  }, [audioRef])
  return playing
}

export function PlayerBar({
  audioRef,
  initialDuration,
  range,
  pendingA,
  onSeek,
  ...controls
}: Props) {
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
    // The progress bar lies along the top edge in place of a border; below it, one row:
    // A-B, loop | prev, play, next | time. Phones sit it on the base color.
    <div className="relative shrink-0 bg-base px-4 py-2 md:bg-transparent md:px-10 md:py-3">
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
      {/* The A-B range as a band across the bar, bracketed at both ends; A alone is a tick. */}
      {range && (
        <div
          aria-hidden
          style={{
            left: at(range.start),
            right: `calc(100% - ${at(range.end)})`,
          }}
          className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-[2px] border-x-2 border-accent bg-accent/25"
        />
      )}
      {pendingA !== null && (
        <div
          aria-hidden
          style={{ left: at(pendingA) }}
          className="pointer-events-none absolute top-0 z-20 h-2.5 w-0.5 -translate-y-1/2 bg-accent"
        />
      )}

      <PlayerControls
        {...controls}
        playing={playing}
        abHint="在正文中选中一段，或按 A、B 设置起点和终点"
        status={
          <>
            <span className="text-text">{formatTime(position)}</span> /{' '}
            {formatTime(duration)}
          </>
        }
      />
    </div>
  )
}

/** One row: A-B, loop | prev, play, next | status. */
export function PlayerControls({
  playing,
  loop,
  abHint,
  onTogglePlay,
  onPrevSentence,
  onNextSentence,
  onToggleLoop,
  onExitRange,
  status,
}: ControlsProps) {
  return (
    <div className="mx-auto grid max-w-[640px] grid-cols-[1fr_auto_1fr] items-center">
      {/* Ghost buttons like prev / next; accent while that loop is on. A-B is set from
            the text (select a passage) or with the A / B keys, so its button only ends it. */}
      {/* -ml-2: line the glyphs, not the button boxes, up with the text column. */}
      <div className="-ml-2 flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => {
            if (loop === 'range') {
              onExitRange()
            }
          }}
          aria-pressed={loop === 'range'}
          aria-disabled={loop !== 'range'}
          aria-label="AB 循环"
          title={loop === 'range' ? '退出 AB 循环 (Esc)' : `AB 循环：${abHint}`}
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
  )
}

type IconButtonProps = {
  label: string
  shortcut: string
  icon: ComponentType<IconProps>
  onClick: () => void
}

function IconButton({ label, shortcut, icon: Icon, onClick }: IconButtonProps) {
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
