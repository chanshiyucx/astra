'use client'

import { useEffect, useState, type CSSProperties, type RefObject } from 'react'
import {
  PlayerShell,
  type PlayerBarBaseProps,
} from '@/components/player/player-shell'
import { listen, percent } from '@/lib/dom'
import { formatTime, type SentenceSpan } from '@/lib/timeline'

export function PlayerBar({
  audioRef,
  initialDuration,
  spans,
  onSeek,
  ...bar
}: PlayerBarBaseProps & {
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
  const { loop, pick } = bar.loopState
  const pendingA = pick?.a ?? null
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
