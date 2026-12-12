'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useFavoritesContext } from '@/components/favorites-provider'
import { MobileHeader } from '@/components/nav'
import {
  FavoriteMarks,
  type FavoriteMark,
} from '@/components/reader/favorite-marks'
import { PlayerBar } from '@/components/reader/player-bar'
import { Transcript } from '@/components/reader/transcript'
import {
  useAudioClock,
  useAutoScroll,
  useLoop,
  usePlayerKeys,
} from '@/components/reader/use-player'
import type { Lesson } from '@/lib/content'
import { placeFavorites } from '@/lib/favorites'
import {
  PREROLL_MS,
  prerollStart,
  resolvePreroll,
  stepSentence,
} from '@/lib/playback'
import { useProgress, useProgressLoaded } from '@/lib/progress'
import { buildSpans, buildTimeline, indexAt } from '@/lib/timeline'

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

  const timeline = buildTimeline(lesson.sentences)
  const wordStarts = timeline.map((w) => w.start)
  const spans = buildSpans(lesson.sentences)
  const sentenceStarts = spans.map((s) => s.start)
  // Sentence id → its index in `spans`, which loops count in.
  const spanIndex = new Map(spans.map((s, i) => [s.id, i]))
  const loop = useLoop(spans.length)

  const { favorites, status, toggle } = useFavoritesContext()
  const favoriteIds = new Set(
    placeFavorites(favorites.lessons[lessonId] ?? [], lesson.sentences).keys(),
  )
  const favoritesEnabled = status === 'ready' || status === 'locked'
  const toggleFavorites = (ids: number[]) =>
    void toggle(lessonId, lesson.sentences, ids)

  // Where the last seek was aimed, before PREROLL_MS was taken off. Until playback
  // reaches it, highlight the target rather than the word before it.
  const targetRef = useRef<number | null>(null)
  // A position waiting for the audio's metadata (see below); a newer seek cancels it.
  const pendingSeek = useRef<AbortController | null>(null)

  /** Point the audio at `ms`: a word or sentence start, so a little before it unless `exact`. */
  const seekAudio = (audio: HTMLAudioElement, ms: number, exact = false) => {
    pendingSeek.current?.abort()
    targetRef.current = exact ? null : ms
    audio.currentTime = (exact ? ms : prerollStart(ms)) / 1000
  }

  const [current, setCurrent] = useState(-1)
  const syncClock = useAudioClock(audioRef, (audio) => {
    // At the end of the loop (or of the file, while looping): back to its start.
    const l = loop.getLoop()
    const ended = audio.ended
    if (
      l &&
      (ended ||
        (!audio.paused && audio.currentTime * 1000 >= spans[l.last].end))
    ) {
      seekAudio(audio, spans[l.first].start)
      if (ended) {
        void audio.play()
      }
    }
    const { time, inPreroll } = resolvePreroll(
      audio.currentTime * 1000,
      targetRef.current,
    )
    if (!inPreroll) {
      targetRef.current = null
    }
    setCurrent(indexAt(wordStarts, time))
  })

  const jumpTo = (ms: number, exact = false) => {
    const audio = audioRef.current
    if (audio) {
      seekAudio(audio, ms, exact)
      syncClock()
    }
  }

  const active = timeline[current]

  // Come back to the sentence last read here (paused: a reload may not start sound by itself),
  // then keep that place as the reader moves on.
  const loaded = useProgressLoaded()
  const restored = useRef(false)
  const restore = useEffectEvent(() => {
    const spot = useProgress.getState().lessons[lessonId]
    const audio = audioRef.current
    if (!spot || !audio || spot.ms <= 0) {
      return
    }
    jumpTo(spot.ms)
    // Before its metadata the audio may not take a position; set it again once it can.
    if (audio.readyState < 1) {
      const ac = new AbortController()
      pendingSeek.current = ac
      audio.addEventListener('loadedmetadata', () => jumpTo(spot.ms), {
        once: true,
        signal: ac.signal,
      })
    }
  })
  useEffect(() => {
    if (loaded && !restored.current) {
      restored.current = true
      restore()
    }
  }, [loaded])
  const saveLesson = useProgress((s) => s.saveLesson)
  const activeSpan = active ? spanIndex.get(active.sentence) : undefined
  const sentenceStart =
    activeSpan === undefined ? undefined : spans[activeSpan].start
  useEffect(() => {
    if (restored.current && sentenceStart !== undefined) {
      saveLesson(lessonId, sentenceStart)
    }
  }, [sentenceStart, lessonId, saveLesson])

  const { onManualScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    active,
    (container) => container.querySelector<HTMLElement>('[data-current]'),
  )

  /** The sentence playing now. A seek lands PREROLL_MS early; count that as already inside it. */
  const sentenceNow = () => {
    const now = (audioRef.current?.currentTime ?? 0) * 1000
    return Math.max(0, indexAt(sentenceStarts, now + PREROLL_MS + 1))
  }

  /** Play from `ms`: a word or sentence start, so a little before it unless `exact`. */
  const seek = (ms: number, play: boolean, exact = false) => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    jumpTo(ms, exact)
    resetManualScroll()
    loop.follow(Math.max(0, indexAt(sentenceStarts, ms)))
    if (play) {
      void audio.play()
    }
  }

  const togglePlay = () => {
    const audio = audioRef.current
    if (audio?.paused) {
      void audio.play()
    } else {
      audio?.pause()
    }
  }

  const jumpSentence = (direction: -1 | 1) => {
    const audio = audioRef.current
    if (!audio || spans.length === 0) {
      return
    }
    const i = sentenceNow()
    const target = stepSentence(
      i,
      audio.currentTime * 1000 - sentenceStarts[i],
      direction,
      spans.length,
      loop.getLoop(),
    )
    seek(sentenceStarts[target], !audio.paused)
  }

  /** Loop the sentences a selection in the text covers, starting from the first. */
  const loopSentences = (firstId: number, lastId: number) => {
    const first = spans.findIndex((s) => s.id >= firstId)
    const last = spans.findLastIndex((s) => s.id <= lastId)
    if (first < 0 || last < first) {
      return
    }
    loop.setRange(first, last)
    seek(spans[first].start, true)
  }

  usePlayerKeys({
    togglePlay,
    prev: () => jumpSentence(-1),
    next: () => jumpSentence(1),
    toggleSentenceLoop: () => loop.toggleSentence(sentenceNow()),
    markA: () => loop.markA(sentenceNow()),
    markB: () => loop.markB(sentenceNow()),
    // F: favorite the sentence playing now, or take it out of the favorites.
    toggleFavorite: () => {
      if (spans.length > 0) {
        toggleFavorites([spans[sentenceNow()].id])
      }
    },
    exitRange: loop.exitRange,
  })

  // The favorites' ticks along the right edge. Picking one moves there and leaves playing or
  // paused as it was; the text scrolls to it either way.
  const favoriteMarks: FavoriteMark[] = lesson.sentences.flatMap((s) =>
    s.start != null && favoriteIds.has(s.id)
      ? [{ id: s.id, start: s.start, text: s.text }]
      : [],
  )
  const pickFavorite = (mark: FavoriteMark) => {
    seek(mark.start, false)
    scrollRef.current
      ?.querySelector(`[data-sentence="${mark.id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  const { loop: activeLoop, pendingA } = loop.state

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
              spanIndex={spanIndex}
              currentSentence={active?.sentence ?? -1}
              currentWord={active?.word ?? -1}
              loop={loop.state}
              favorites={favoriteIds}
              onWordClick={(ms) => seek(ms, true)}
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
        loop={activeLoop?.kind ?? null}
        range={
          activeLoop?.kind === 'range'
            ? {
                start: spans[activeLoop.first].start,
                end: spans[activeLoop.last].end,
              }
            : null
        }
        pendingA={pendingA === null ? null : spans[pendingA].start}
        onSeek={(ms) => seek(ms, false, true)}
        onTogglePlay={togglePlay}
        onPrevSentence={() => jumpSentence(-1)}
        onNextSentence={() => jumpSentence(1)}
        onToggleLoop={() => loop.toggleSentence(sentenceNow())}
        onExitRange={loop.exitRange}
      />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
