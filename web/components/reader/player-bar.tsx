'use client'

import type { IconProps } from '@mingcute/react'
import { PauseFilled } from '@mingcute/react/core-filled/pause'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { SkipForwardFilled } from '@mingcute/react/core-filled/skip-forward'
import { SkipPreviousFilled } from '@mingcute/react/core-filled/skip-previous'
import { DownSmallRegular } from '@mingcute/react/core-regular/down-small'
import { RepeatOneRegular } from '@mingcute/react/core-regular/repeat-one'
import {
  useEffect,
  useState,
  type ComponentType,
  type CSSProperties,
  type RefObject,
} from 'react'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

const RATES = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5]

type Props = {
  audioRef: RefObject<HTMLAudioElement | null>
  /** Seconds, shown until the audio metadata loads. */
  initialDuration: number
  loop: boolean
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onToggleLoop: () => void
}

export function PlayerBar({
  audioRef,
  initialDuration,
  loop,
  onTogglePlay,
  onPrevSentence,
  onNextSentence,
  onToggleLoop,
}: Props) {
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(initialDuration)
  const [rate, setRate] = useState(1)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const sync = () => {
      setPlaying(!audio.paused)
      setTime(audio.currentTime)
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration)
      }
    }
    const events = [
      'play',
      'pause',
      'ended',
      'seeked',
      'timeupdate',
      'loadedmetadata',
      'durationchange',
    ]
    events.forEach((name) => audio.addEventListener(name, sync))
    return () => events.forEach((name) => audio.removeEventListener(name, sync))
  }, [audioRef])

  const changeRate = (value: number) => {
    setRate(value)
    if (audioRef.current) {
      audioRef.current.playbackRate = value
    }
  }

  const position = Math.min(time, duration || 0)
  const progress = duration > 0 ? (position / duration) * 100 : 0

  return (
    // On a phone the bar sits on the base color; from md up it is part of the reading card.
    <div className="shrink-0 border-t border-highlight-med bg-base px-4 pt-3 pb-3.5 [--range-ring:var(--color-base)] md:bg-transparent md:px-10 md:pt-2.5 md:pb-3 md:[--range-ring:var(--color-surface)]">
      <div className="mx-auto flex max-w-[640px] flex-col gap-1.5 md:gap-2">
        <div className="flex items-center gap-2.5 font-mono text-[11px] text-subtle md:gap-3.5 md:text-xs">
          <span className="md:w-10 md:text-right">{formatTime(position)}</span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={position}
            onChange={(e) => {
              if (audioRef.current) {
                audioRef.current.currentTime = Number(e.target.value)
              }
            }}
            style={{ '--progress': `${progress}%` } as CSSProperties}
            className="range-slider min-w-0 flex-1"
            aria-label="播放进度"
            aria-valuetext={`${formatTime(position)} / ${formatTime(duration)}`}
          />
          <span className="md:w-10">{formatTime(duration)}</span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div className="relative w-fit">
            <select
              value={rate}
              onChange={(e) => changeRate(Number(e.target.value))}
              className="h-11 cursor-pointer appearance-none rounded-[9px] bg-transparent pr-7 pl-3 font-mono text-xs text-text md:h-8 md:bg-base md:ring-1 md:ring-highlight-med md:ring-inset"
              aria-label="播放速度"
            >
              {RATES.map((r) => (
                <option key={r} value={r}>
                  {Number.isInteger(r) ? r.toFixed(1) : r}×
                </option>
              ))}
            </select>
            <DownSmallRegular
              size={16}
              className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-subtle"
              aria-hidden
            />
          </div>

          <div className="flex items-center gap-3.5">
            <IconButton
              label="上一句"
              shortcut="←"
              icon={SkipPreviousFilled}
              onClick={onPrevSentence}
            />
            <button
              type="button"
              onClick={onTogglePlay}
              className="grid size-12 place-items-center rounded-full bg-accent text-surface shadow-card transition-opacity hover:opacity-90 md:size-11 dark:text-base"
              aria-label={playing ? '暂停' : '播放'}
              title={`${playing ? '暂停' : '播放'} (空格)`}
            >
              {playing ? (
                <PauseFilled size={22} className="md:size-5" aria-hidden />
              ) : (
                <PlayFilled size={22} className="md:size-5" aria-hidden />
              )}
            </button>
            <IconButton
              label="下一句"
              shortcut="→"
              icon={SkipForwardFilled}
              onClick={onNextSentence}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onToggleLoop}
              aria-pressed={loop}
              aria-label="单句循环"
              title="单句循环 (R)"
              className={cn(
                'grid size-11 place-items-center rounded-[9px] transition-colors md:size-8',
                loop
                  ? 'bg-accent/15 text-accent'
                  : 'text-subtle hover:bg-overlay hover:text-text',
              )}
            >
              <RepeatOneRegular size={18} aria-hidden />
            </button>
          </div>
        </div>
      </div>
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
      className="grid size-11 place-items-center rounded-full text-text transition-colors hover:bg-overlay md:size-9"
      aria-label={label}
      title={`${label} (${shortcut})`}
    >
      <Icon size={20} aria-hidden />
    </button>
  )
}
