'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import {
  FavoriteMarks,
  type FavoriteMark,
} from '@/components/lesson/favorite-marks'
import { Transcript } from '@/components/lesson/transcript'
import { PlayerBar } from '@/components/player/player-bar'
import { useListenTracker } from '@/components/player/use-listen-tracker'
import {
  playAudio,
  scrollBehavior,
  useAudioClock,
  useAutoScroll,
  useLoop,
  useMetadataSeek,
  usePlayerKeys,
  usePlaying,
} from '@/components/player/use-player'
import { MobileHeader, useNav } from '@/components/shell/nav'
import { placeFavorites } from '@/lib/favorites/model'
import { prerollStart, resolvePreroll, stepSentence } from '@/lib/playback'
import {
  progressStore,
  useProgress,
  useProgressLoaded,
} from '@/lib/progress/local'
import type { ReaderLesson } from '@/lib/schema'
import { buildTimeline, type TimedWord } from '@/lib/timeline'

type PositionSource = 'playback' | 'seek' | 'passive'

type Props = {
  lessonId: string
  lesson: ReaderLesson
  title: string
  audioSrc: string
}

export function LessonReader({ lessonId, lesson, title, audioSrc }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const playing = usePlaying(audioRef)
  const { setPlayingLesson } = useNav()
  useEffect(() => {
    if (!playing) return
    setPlayingLesson(lessonId)
    return () => setPlayingLesson(null)
  }, [playing, lessonId, setPlayingLesson])

  useListenTracker(audioRef, () => lessonId)

  const { wordAt, spans, spanIndex, matchesSentence } = buildTimeline(
    lesson.sentences,
  )
  const loop = useLoop(spans.length)
  const metadataSeek = useMetadataSeek()

  const { favorites, status, toggle } = useFavoritesContext()
  const favoriteIds = new Set(
    placeFavorites(favorites.lessons[lessonId] ?? [], lesson.sentences).keys(),
  )
  const favoritesEnabled = status === 'ready' || status === 'locked'
  const toggleFavorites = (ids: number[]) =>
    void toggle(lessonId, lesson.sentences, ids)

  const targetRef = useRef<number | null>(null)
  const [active, setActive] = useState<TimedWord>()
  const current = active?.span ?? 0

  const { onManualScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    active,
    (container) => container.querySelector<HTMLElement>('[data-current]'),
  )

  const [outside, setOutside] = useState<'above' | 'below' | null>(null)
  useEffect(() => {
    const root = scrollRef.current
    const word = root?.querySelector('[data-current]')
    if (!root || !word) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.rootBounds) return
        setOutside(
          entry.isIntersecting
            ? null
            : entry.boundingClientRect.top < entry.rootBounds.top
              ? 'above'
              : 'below',
        )
      },
      { root },
    )
    observer.observe(word)
    return () => observer.disconnect()
  }, [active])

  const returnToWord = () => {
    resetManualScroll()
    scrollRef.current
      ?.querySelector('[data-current]')
      ?.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
  }

  const loaded = useProgressLoaded()
  const spot = useProgress((state) => state.lessons[lessonId])
  const sentence = useRef<number | undefined>(undefined)

  // An explicit play or seek can reclaim focus from another device even
  // within the same sentence. The store skips writes when neither changed.
  const rememberPosition = () => {
    if (!loaded) return
    const state = progressStore.getState()
    if (sentence.current === undefined) {
      state.setLesson(lessonId)
    } else {
      state.saveLesson(lessonId, sentence.current)
    }
  }

  const highlight = (word: TimedWord | undefined, source: PositionSource) => {
    setActive(word)
    const start = word && spans[word.span].start
    const changed = start !== sentence.current
    sentence.current = start
    if (
      source === 'seek' ||
      (source === 'playback' && changed && start !== undefined)
    ) {
      rememberPosition()
    }
  }

  const positionAudio = (
    audio: HTMLAudioElement,
    ms: number,
    source: PositionSource,
    exact = false,
  ) => {
    metadataSeek.cancel()
    targetRef.current = exact ? null : ms
    audio.currentTime = (exact ? ms : prerollStart(ms)) / 1000
    const word = wordAt(ms)
    highlight(word, source)
    return word
  }

  const seek = (
    ms: number,
    { play = false, exact = false, restore = false } = {},
  ) => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    resetManualScroll()
    const word = positionAudio(audio, ms, restore ? 'passive' : 'seek', exact)
    loop.follow(word?.span ?? 0)
    if (play) {
      playAudio(audio)
    }
  }

  useAudioClock(audioRef, (audio, ended) => {
    if (audio.readyState < 1) {
      return
    }
    const activeLoop = loop.getLoop()
    if (
      activeLoop &&
      (ended ||
        (!audio.paused &&
          !audio.seeking &&
          audio.currentTime * 1000 >= spans[activeLoop.last].end))
    ) {
      positionAudio(audio, spans[activeLoop.first].start, 'playback')
      if (ended) {
        playAudio(audio)
      }
      return
    }
    const { time, inPreroll } = resolvePreroll(
      audio.currentTime * 1000,
      targetRef.current,
    )
    if (!inPreroll) {
      targetRef.current = null
    }
    highlight(wordAt(time), !audio.paused || ended ? 'playback' : 'passive')
  })

  // Reconcile on mount, on reveal and when another device moves this lesson.
  // Leave an already paused word in place if its sentence hasn't changed.
  const follow = useEffectEvent((ms: number) => {
    const audio = audioRef.current
    if (
      !audio?.paused ||
      (audio.readyState >= 1 && matchesSentence(ms, sentence.current))
    ) {
      return
    }
    seek(ms, { restore: true })
    if (audio.readyState < 1) {
      metadataSeek.schedule(audio, () => {
        if (audio.paused) seek(ms, { restore: true })
      })
    }
  })
  useEffect(() => {
    if (loaded && spot) follow(spot.ms)
  }, [loaded, spot])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    if (audio.paused) {
      rememberPosition()
      playAudio(audio)
    } else {
      audio.pause()
    }
  }

  const jumpSentence = (direction: -1 | 1) => {
    const audio = audioRef.current
    if (!audio || spans.length === 0) {
      return
    }
    const target = stepSentence(
      current,
      audio.currentTime * 1000 - spans[current].start,
      direction,
      spans.length,
      loop.getLoop(),
    )
    seek(spans[target].start)
  }

  const loopSentences = (firstId: number, lastId: number) => {
    const first = spanIndex.get(firstId)
    const last = spanIndex.get(lastId)
    if (first === undefined || last === undefined) {
      return
    }
    loop.setRange(first, last)
    seek(spans[first].start, { play: true })
  }

  usePlayerKeys({
    togglePlay,
    prev: () => jumpSentence(-1),
    next: () => jumpSentence(1),
    toggleSentenceLoop: () => loop.toggleSentence(current),
    markA: () => loop.markA(current),
    markB: () => loop.markB(current),
    toggleFavorite: () => {
      if (spans.length > 0) {
        toggleFavorites([spans[current].id])
      }
    },
    exitRange: loop.exitRange,
  })

  const favoriteMarks: FavoriteMark[] = lesson.sentences.flatMap((s) =>
    s.start !== null && favoriteIds.has(s.id)
      ? [{ id: s.id, start: s.start, text: s.text }]
      : [],
  )
  const pickFavorite = (mark: FavoriteMark) => {
    seek(mark.start)
    scrollRef.current
      ?.querySelector(`[data-sentence="${mark.id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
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
          className="scroll-fade min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
        >
          <article className="mx-auto max-w-180 px-6 pt-6 pb-[40dvh] md:px-10 md:pt-10 lg:pt-16">
            <h1
              lang="en"
              className="mb-6 text-[clamp(1.625rem,3.4vw,1.875rem)] leading-tight font-extrabold text-balance max-md:hidden lg:mb-8"
            >
              {title}
            </h1>
            <Transcript
              lesson={lesson}
              spanIndex={spanIndex}
              currentSentence={active?.sentence ?? -1}
              currentWord={active?.word ?? -1}
              loop={loop.state}
              favorites={favoriteIds}
              onWordClick={(ms) => seek(ms, { play: true })}
              onLoopSelection={loopSentences}
              onFavoriteSelection={favoritesEnabled ? toggleFavorites : null}
            />
          </article>
        </div>
        {active && outside && (
          <button
            type="button"
            onClick={returnToWord}
            className="return-to-word absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-highlight-med bg-surface px-4 py-2.5 text-xs font-bold whitespace-nowrap text-text shadow-card transition-colors hover:border-accent hover:text-accent"
          >
            <svg
              aria-hidden
              className={outside === 'below' ? 'rotate-180' : ''}
              width="14"
              height="14"
              viewBox="0 0 16 16"
              stroke="currentColor"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.7"
            >
              <path d="M8 14V2m-5 5 5-5 5 5" />
            </svg>
            回到当前句
          </button>
        )}
        <FavoriteMarks
          marks={favoriteMarks}
          duration={lesson.duration}
          onPick={pickFavorite}
        />
      </div>
      <PlayerBar
        playing={playing}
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
        onSeek={(ms) => seek(ms, { exact: true })}
        onTogglePlay={togglePlay}
        onPrevSentence={() => jumpSentence(-1)}
        onNextSentence={() => jumpSentence(1)}
        onToggleLoop={() => loop.toggleSentence(current)}
        awaitingEnd={loop.state.pendingA !== null}
        onMarkA={() => loop.markA(current)}
        onMarkB={() => loop.markB(current)}
        onExitRange={loop.exitRange}
      />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
