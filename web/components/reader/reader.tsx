'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MobileHeader } from '@/components/nav'
import { PlayerBar } from '@/components/reader/player-bar'
import { Transcript } from '@/components/reader/transcript'
import type { Lesson } from '@/lib/content'
import { buildTimeline, indexAt } from '@/lib/timeline'

/** Start playback a little before a word or sentence so its onset is not clipped. */
const PREROLL_MS = 150
/** "Previous sentence" restarts the current one if it has played this long. */
const RESTART_SENTENCE_MS = 1000
/** After the reader scrolls by hand, stop following the audio for this long. */
const MANUAL_SCROLL_HOLD_MS = 4000

type Props = {
  lesson: Lesson
  title: string
  audioSrc: string
}

export function Reader({ lesson, title, audioSrc }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const manualScrollAt = useRef(0)

  const timeline = useMemo(() => buildTimeline(lesson.sentences), [lesson])
  const wordStarts = useMemo(() => timeline.map((w) => w.start), [timeline])
  // Spoken sentences in order; one without an end runs until the next one starts.
  const spans = useMemo(() => {
    const starts = lesson.sentences.flatMap((s) =>
      s.start == null ? [] : [{ start: s.start, end: s.end }],
    )
    return starts.map((s, i) => ({
      start: s.start,
      end: s.end ?? starts[i + 1]?.start ?? Infinity,
    }))
  }, [lesson])
  const sentenceStarts = useMemo(() => spans.map((s) => s.start), [spans])

  // Single-sentence loop: the index into `spans` being repeated, or null. A ref so the
  // frame loop reads it without restarting; `loop` mirrors it for rendering.
  const loopRef = useRef<number | null>(null)
  const [loop, setLoop] = useState(false)

  // Poll the audio clock every frame: `timeupdate` fires only ~4 times a second, too coarse for words.
  const [current, setCurrent] = useState(-1)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      if (audio) {
        const ms = audio.currentTime * 1000
        const looped = loopRef.current === null ? null : spans[loopRef.current]
        if (looped && (audio.ended || (!audio.paused && ms >= looped.end))) {
          audio.currentTime = Math.max(0, looped.start - PREROLL_MS) / 1000
          if (audio.ended) {
            void audio.play()
          }
        } else {
          setCurrent(indexAt(wordStarts, ms))
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [wordStarts, spans])

  const active = timeline[current]

  // Keep the current word in the comfortable middle of the view.
  useEffect(() => {
    const container = scrollRef.current
    if (
      !active ||
      !container ||
      Date.now() - manualScrollAt.current < MANUAL_SCROLL_HOLD_MS
    ) {
      return
    }
    const el = container.querySelector<HTMLElement>('[data-current]')
    if (!el) {
      return
    }
    const view = container.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    if (
      rect.top < view.top + view.height * 0.2 ||
      rect.bottom > view.bottom - view.height * 0.3
    ) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [active])

  const seek = useCallback(
    (ms: number, play: boolean) => {
      const audio = audioRef.current
      if (!audio) {
        return
      }
      audio.currentTime = Math.max(0, ms - PREROLL_MS) / 1000
      manualScrollAt.current = 0
      // While looping, moving to another sentence loops that one instead.
      if (loopRef.current !== null) {
        loopRef.current = Math.max(0, indexAt(sentenceStarts, ms))
      }
      if (play) {
        void audio.play()
      }
    },
    [sentenceStarts],
  )

  const toggleLoop = useCallback(() => {
    if (loopRef.current !== null) {
      loopRef.current = null
      setLoop(false)
      return
    }
    const now = (audioRef.current?.currentTime ?? 0) * 1000
    // Same allowance as jumpSentence: a seek lands PREROLL_MS before its sentence.
    loopRef.current = Math.max(0, indexAt(sentenceStarts, now + PREROLL_MS + 1))
    setLoop(true)
  }, [sentenceStarts])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      if (audio.paused) {
        void audio.play()
      } else {
        audio.pause()
      }
    }
  }, [])

  const jumpSentence = useCallback(
    (direction: -1 | 1) => {
      const audio = audioRef.current
      if (!audio || sentenceStarts.length === 0) {
        return
      }
      const now = audio.currentTime * 1000
      // A jump lands PREROLL_MS early; count that as already inside the target sentence.
      const i = indexAt(sentenceStarts, now + PREROLL_MS + 1)
      const restart =
        direction < 0 && i >= 0 && now - sentenceStarts[i] > RESTART_SENTENCE_MS
      const target = Math.min(
        Math.max(restart ? i : i + direction, 0),
        sentenceStarts.length - 1,
      )
      seek(sentenceStarts[target], !audio.paused)
    },
    [sentenceStarts, seek],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      // Leave keys to focused controls (Space on a button, arrows on the slider).
      if (
        e.target instanceof Element &&
        e.target.closest(
          'input, select, textarea, button, a, [contenteditable]',
        )
      ) {
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        jumpSentence(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        jumpSentence(1)
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        toggleLoop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, jumpSentence, toggleLoop])

  const onWordClick = useCallback((ms: number) => seek(ms, true), [seek])
  const onManualScroll = () => {
    manualScrollAt.current = Date.now()
  }

  return (
    <>
      <MobileHeader title={title} />
      <div
        ref={scrollRef}
        onWheel={onManualScroll}
        onTouchMove={onManualScroll}
        className="min-h-0 flex-1 [scrollbar-gutter:stable_both-edges] overflow-y-auto"
      >
        <article className="mx-auto max-w-[720px] px-6 pt-6 pb-10 md:px-10 md:pt-16">
          {/* On a phone the title is in the top bar. */}
          <h1 className="mb-8 text-[34px] leading-tight font-bold tracking-[-0.01em] max-md:hidden">
            {title}
          </h1>
          <Transcript
            lesson={lesson}
            currentSentence={active?.sentence ?? -1}
            currentWord={active?.word ?? -1}
            onWordClick={onWordClick}
          />
        </article>
      </div>
      <PlayerBar
        audioRef={audioRef}
        initialDuration={lesson.duration / 1000}
        loop={loop}
        onTogglePlay={togglePlay}
        onPrevSentence={() => jumpSentence(-1)}
        onNextSentence={() => jumpSentence(1)}
        onToggleLoop={toggleLoop}
      />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
