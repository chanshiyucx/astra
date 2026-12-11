'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MobileHeader } from '@/components/nav'
import {
  FavoriteMarks,
  type FavoriteMark,
} from '@/components/reader/favorite-marks'
import { PlayerBar } from '@/components/reader/player-bar'
import { usePlayerKeys } from '@/components/reader/player-keys'
import { Transcript, type LoopView } from '@/components/reader/transcript'
import { useFavorites } from '@/components/reader/use-favorites'
import type { Lesson } from '@/lib/content'
import { useProgress, useProgressLoaded } from '@/lib/progress'
import { buildTimeline, indexAt } from '@/lib/timeline'

/** Start playback a little before a word or sentence so its onset is not clipped. */
const PREROLL_MS = 150
/** "Previous sentence" restarts the current one if it has played this long. */
const RESTART_SENTENCE_MS = 1000
/** After the reader scrolls by hand, stop following the audio for this long. */
const MANUAL_SCROLL_HOLD_MS = 4000

/**
 * The sentences being repeated, as indexes into `spans`. "sentence" (R) follows the
 * reader to whichever sentence they move to; "range" (A-B) stays put, and moving
 * outside it ends the loop.
 */
type Loop = { kind: 'sentence' | 'range'; first: number; last: number }

type Props = {
  /** The catalog slug, which favorites are filed under. */
  lessonId: string
  lesson: Lesson
  title: string
  audioSrc: string
}

export function Reader({ lessonId, lesson, title, audioSrc }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const manualScrollAt = useRef(0)

  const timeline = useMemo(() => buildTimeline(lesson.sentences), [lesson])
  const wordStarts = useMemo(() => timeline.map((w) => w.start), [timeline])
  // Spoken sentences in order; one without an end runs until the next one starts.
  const spans = useMemo(() => {
    const timed = lesson.sentences.flatMap((s) =>
      s.start == null ? [] : [{ id: s.id, start: s.start, end: s.end }],
    )
    return timed.map((s, i) => ({
      id: s.id,
      start: s.start,
      end: s.end ?? timed[i + 1]?.start ?? Infinity,
    }))
  }, [lesson])
  const sentenceStarts = useMemo(() => spans.map((s) => s.start), [spans])

  // A ref so the frame loop reads it without restarting; `loop` mirrors it for rendering.
  const loopRef = useRef<Loop | null>(null)
  const [loop, setLoopState] = useState<Loop | null>(null)
  const setLoop = useCallback((next: Loop | null) => {
    loopRef.current = next
    setLoopState(next)
  }, [])
  const {
    ids: favoriteIds,
    toggle: toggleFavorites,
    enabled: favoritesEnabled,
  } = useFavorites(lessonId, lesson.sentences)

  // "A" pressed, waiting for "B": an index into `spans`.
  const [pendingA, setPendingA] = useState<number | null>(null)

  // Where the last seek was aimed, before PREROLL_MS was taken off. Until playback
  // reaches it, highlight the target rather than the word before it.
  const targetRef = useRef<number | null>(null)
  const jumpTo = useCallback((ms: number, exact = false) => {
    const audio = audioRef.current
    if (audio) {
      targetRef.current = exact ? null : ms
      audio.currentTime = (exact ? ms : Math.max(0, ms - PREROLL_MS)) / 1000
    }
  }, [])

  // Next keeps a page it leaves mounted, hidden (for going back): stop the sound when it does.
  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [])

  // Poll the audio clock every frame: `timeupdate` fires only ~4 times a second, too coarse for words.
  const [current, setCurrent] = useState(-1)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      if (audio) {
        const ms = audio.currentTime * 1000
        const l = loopRef.current
        if (l && (audio.ended || (!audio.paused && ms >= spans[l.last].end))) {
          jumpTo(spans[l.first].start)
          if (audio.ended) {
            void audio.play()
          }
        } else {
          const target = targetRef.current
          const inPreroll =
            target !== null && ms < target && ms >= target - PREROLL_MS - 1
          if (!inPreroll) {
            targetRef.current = null
          }
          setCurrent(indexAt(wordStarts, inPreroll ? target : ms))
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [wordStarts, spans, jumpTo])

  const active = timeline[current]

  // Come back to the sentence last read here (paused: a reload may not start sound by itself),
  // then keep that place as the reader moves on.
  const loaded = useProgressLoaded()
  const restored = useRef(false)
  useEffect(() => {
    if (!loaded || restored.current) {
      return
    }
    restored.current = true
    const spot = useProgress.getState().lessons[lessonId]
    const audio = audioRef.current
    if (spot && audio && spot.ms > 0) {
      jumpTo(spot.ms)
      // Before its metadata the audio may not take a position; set it again once it can.
      if (audio.readyState < 1) {
        audio.addEventListener('loadedmetadata', () => jumpTo(spot.ms), {
          once: true,
        })
      }
    }
  }, [loaded, lessonId, jumpTo])
  const saveLesson = useProgress((s) => s.saveLesson)
  const sentenceStart = active
    ? spans.find((s) => s.id === active.sentence)?.start
    : undefined
  useEffect(() => {
    if (restored.current && sentenceStart !== undefined) {
      saveLesson(lessonId, sentenceStart)
    }
  }, [sentenceStart, lessonId, saveLesson])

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

  /** The sentence playing now. A seek lands PREROLL_MS early; count that as already inside it. */
  const sentenceNow = useCallback(() => {
    const now = (audioRef.current?.currentTime ?? 0) * 1000
    return Math.max(0, indexAt(sentenceStarts, now + PREROLL_MS + 1))
  }, [sentenceStarts])

  /** Play from `ms`: a word or sentence start, so a little before it unless `exact`. */
  const seek = useCallback(
    (ms: number, play: boolean, exact = false) => {
      const audio = audioRef.current
      if (!audio) {
        return
      }
      jumpTo(ms, exact)
      manualScrollAt.current = 0
      const l = loopRef.current
      if (l) {
        const i = Math.max(0, indexAt(sentenceStarts, ms))
        if (l.kind === 'sentence' && i !== l.first) {
          setLoop({ kind: 'sentence', first: i, last: i })
        } else if (l.kind === 'range' && (i < l.first || i > l.last)) {
          setLoop(null)
        }
      }
      if (play) {
        void audio.play()
      }
    },
    [sentenceStarts, setLoop, jumpTo],
  )

  const toggleSentenceLoop = useCallback(() => {
    setPendingA(null)
    if (loopRef.current?.kind === 'sentence') {
      setLoop(null)
    } else {
      const i = sentenceNow()
      setLoop({ kind: 'sentence', first: i, last: i })
    }
  }, [sentenceNow, setLoop])

  /** A: mark the start. While an A-B loop runs, move its start instead. */
  const markA = useCallback(() => {
    const i = sentenceNow()
    const l = loopRef.current
    if (l?.kind === 'range') {
      setLoop({
        kind: 'range',
        first: Math.min(i, l.last),
        last: Math.max(i, l.last),
      })
    } else {
      setPendingA(i)
    }
  }, [sentenceNow, setLoop])

  /** B: mark the end and start looping. Without an A, the loop is this one sentence. */
  const markB = useCallback(() => {
    const i = sentenceNow()
    const l = loopRef.current
    const a = l?.kind === 'range' ? l.first : (pendingA ?? i)
    setLoop({ kind: 'range', first: Math.min(a, i), last: Math.max(a, i) })
    setPendingA(null)
  }, [sentenceNow, pendingA, setLoop])

  /** F: favorite the sentence playing now, or take it out of the favorites. */
  const toggleFavoriteNow = useCallback(() => {
    if (spans.length > 0) {
      void toggleFavorites([spans[sentenceNow()].id])
    }
  }, [spans, sentenceNow, toggleFavorites])

  const exitRange = useCallback(() => {
    setPendingA(null)
    if (loopRef.current?.kind === 'range') {
      setLoop(null)
    }
  }, [setLoop])

  /** Loop the sentences a selection in the text covers, starting from the first. */
  const loopSentences = useCallback(
    (firstId: number, lastId: number) => {
      const first = spans.findIndex((s) => s.id >= firstId)
      const last = spans.findLastIndex((s) => s.id <= lastId)
      if (first < 0 || last < first) {
        return
      }
      setPendingA(null)
      setLoop({ kind: 'range', first, last })
      seek(spans[first].start, true)
    },
    [spans, seek, setLoop],
  )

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
      if (!audio || spans.length === 0) {
        return
      }
      const now = audio.currentTime * 1000
      const i = sentenceNow()
      const restart =
        direction < 0 && now - sentenceStarts[i] > RESTART_SENTENCE_MS
      let target = Math.min(
        Math.max(restart ? i : i + direction, 0),
        spans.length - 1,
      )
      // Inside an A-B loop, prev / next wrap around within it.
      const l = loopRef.current
      if (l?.kind === 'range') {
        if (target > l.last) {
          target = l.first
        } else if (target < l.first) {
          target = l.last
        }
      }
      seek(sentenceStarts[target], !audio.paused)
    },
    [spans, sentenceStarts, sentenceNow, seek],
  )

  usePlayerKeys({
    togglePlay,
    prev: () => jumpSentence(-1),
    next: () => jumpSentence(1),
    toggleSentenceLoop,
    markA,
    markB,
    toggleFavorite: toggleFavoriteNow,
    exitRange,
  })

  const onWordClick = useCallback((ms: number) => seek(ms, true), [seek])

  // The favorites' ticks along the right edge. Picking one moves there and leaves playing or
  // paused as it was; the text scrolls to it either way.
  const favoriteMarks = useMemo<FavoriteMark[]>(
    () =>
      lesson.sentences.flatMap((s) =>
        s.start != null && favoriteIds.has(s.id)
          ? [{ id: s.id, start: s.start, text: s.text }]
          : [],
      ),
    [lesson, favoriteIds],
  )
  const pickFavorite = useCallback(
    (mark: FavoriteMark) => {
      seek(mark.start, false)
      scrollRef.current
        ?.querySelector(`[data-sentence="${mark.id}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    },
    [seek],
  )
  const onManualScroll = () => {
    manualScrollAt.current = Date.now()
  }

  // What the text shows of the loop.
  const loopView = useMemo<LoopView | null>(() => {
    if (loop) {
      const range = loop.kind === 'range'
      return {
        ids: new Set(spans.slice(loop.first, loop.last + 1).map((s) => s.id)),
        a: range ? spans[loop.first].id : null,
        b: range ? spans[loop.last].id : null,
        pending: false,
      }
    }
    if (pendingA !== null) {
      return { ids: new Set(), a: spans[pendingA].id, b: null, pending: true }
    }
    return null
  }, [loop, pendingA, spans])

  return (
    <>
      <MobileHeader title={title} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onWheel={onManualScroll}
          onTouchMove={onManualScroll}
          className="min-h-0 flex-1 [scrollbar-gutter:stable_both-edges] overflow-y-auto"
        >
          <article className="mx-auto max-w-[720px] px-6 pt-6 pb-10 md:px-10 md:pt-16">
            {/* On a phone the title is in the top bar. */}
            <h1 className="mb-8 text-3xl font-extrabold max-md:hidden">
              {title}
            </h1>
            <Transcript
              lesson={lesson}
              currentSentence={active?.sentence ?? -1}
              currentWord={active?.word ?? -1}
              loop={loopView}
              favorites={favoriteIds}
              onWordClick={onWordClick}
              onLoopSelection={loopSentences}
              onFavoriteSelection={favoritesEnabled ? toggleFavorites : null}
            />
          </article>
        </div>
        <FavoriteMarks
          marks={favoriteMarks}
          duration={lesson.duration}
          onPick={pickFavorite}
        />
      </div>
      <PlayerBar
        audioRef={audioRef}
        initialDuration={lesson.duration / 1000}
        loop={loop?.kind ?? null}
        range={
          loop?.kind === 'range'
            ? { start: spans[loop.first].start, end: spans[loop.last].end }
            : null
        }
        pendingA={pendingA === null ? null : spans[pendingA].start}
        onSeek={(ms) => seek(ms, false, true)}
        onTogglePlay={togglePlay}
        onPrevSentence={() => jumpSentence(-1)}
        onNextSentence={() => jumpSentence(1)}
        onToggleLoop={toggleSentenceLoop}
        onExitRange={exitRange}
      />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
