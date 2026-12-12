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
import { progressStore, useProgress, useProgressLoaded } from '@/lib/progress'
import { buildSpans, buildTimeline, indexAt } from '@/lib/timeline'

type Props = {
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
  const spanIndex = new Map(spans.map((s, i) => [s.id, i]))
  const loop = useLoop(spans.length)

  const { favorites, status, toggle } = useFavoritesContext()
  const favoriteIds = new Set(
    placeFavorites(favorites.lessons[lessonId] ?? [], lesson.sentences).keys(),
  )
  const favoritesEnabled = status === 'ready' || status === 'locked'
  const toggleFavorites = (ids: number[]) =>
    void toggle(lessonId, lesson.sentences, ids)

  const targetRef = useRef<number | null>(null)
  const pendingSeek = useRef<AbortController | null>(null)

  const seekAudio = (audio: HTMLAudioElement, ms: number, exact = false) => {
    pendingSeek.current?.abort()
    targetRef.current = exact ? null : ms
    audio.currentTime = (exact ? ms : prerollStart(ms)) / 1000
  }

  const [current, setCurrent] = useState(-1)
  useAudioClock(audioRef, (audio, ended) => {
    if (audio.readyState < 1) {
      return
    }
    const l = loop.getLoop()
    if (
      l &&
      (ended ||
        (!audio.paused &&
          !audio.seeking &&
          audio.currentTime * 1000 >= spans[l.last].end))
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
      setCurrent(indexAt(wordStarts, ms))
    }
  }

  const active = timeline[current]

  const loaded = useProgressLoaded()
  const restored = useRef(false)
  const restore = useEffectEvent(() => {
    const spot = progressStore.getState().lessons[lessonId]
    const audio = audioRef.current
    if (!spot || !audio || spot.ms <= 0) {
      return
    }
    jumpTo(spot.ms)
    // Retry once the media is seekable.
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

  // Include preroll in the target sentence.
  const sentenceNow = () => {
    const now = (audioRef.current?.currentTime ?? 0) * 1000
    return Math.max(0, indexAt(sentenceStarts, now + PREROLL_MS + 1))
  }

  const seek = (ms: number, play: boolean, exact = false) => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    resetManualScroll()
    loop.follow(Math.max(0, indexAt(sentenceStarts, ms)))
    jumpTo(ms, exact)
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
    toggleFavorite: () => {
      if (spans.length > 0) {
        toggleFavorites([spans[sentenceNow()].id])
      }
    },
    exitRange: loop.exitRange,
  })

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
          className="min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
        >
          <article className="mx-auto max-w-180 px-6 pt-6 pb-10 md:px-10 md:pt-16">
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
