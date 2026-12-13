'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ExplainPanel } from '@/components/explain/explain-panel'
import { useLessonExplain } from '@/components/explain/use-explanations'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { SentenceMarks } from '@/components/lesson/sentence-marks'
import { Transcript } from '@/components/lesson/transcript'
import { PlayerBar } from '@/components/player/player-bar'
import { ReturnToCurrent } from '@/components/player/return-to-current'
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
import { MobileHeader, usePlayingLesson } from '@/components/shell/nav'
import { placeFavorites } from '@/lib/favorites/model'
import { prerollStart, resolvePreroll, stepSentence } from '@/lib/playback'
import {
  progressStore,
  useProgress,
  useProgressLoaded,
} from '@/lib/progress/local'
import type { ReaderLesson } from '@/lib/schema'
import type { SentenceMark } from '@/lib/sentence-marks'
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
  usePlayingLesson(playing ? lessonId : null)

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
  const favoritesEnabled = status === 'ready'
  const toggleFavorites = (ids: number[]) =>
    void toggle(lessonId, lesson.sentences, ids)

  const explain = useLessonExplain(lessonId, lesson.sentences)
  const targetRef = useRef<number | null>(null)
  // End time (ms) for single-sentence Play; cleared by any seek or loop.
  const stopAtRef = useRef<number | null>(null)
  const [active, setActive] = useState<TimedWord>()
  const current = active?.span ?? 0

  const findCurrent = (container: HTMLDivElement) =>
    container.querySelector<HTMLElement>('[data-current]')
  const { onManualScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    active,
    findCurrent,
  )

  const loaded = useProgressLoaded()
  const spot = useProgress((state) => state.lessons[lessonId])
  const sentence = useRef<number | undefined>(undefined)

  // An explicit play or seek can reclaim focus from another device even
  // within the same sentence. The store skips writes when neither changed.
  const rememberPosition = (position = sentence.current) => {
    if (!loaded) return
    const state = progressStore.getState()
    if (position === undefined) {
      state.setLesson(lessonId)
    } else {
      state.saveLesson(lessonId, position)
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
      // Seeking into the intro explicitly resets a previously saved sentence.
      rememberPosition(start ?? 0)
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
    const at = (exact ? ms : prerollStart(ms)) / 1000
    audio.currentTime = at
    if (audio.readyState < 1) {
      metadataSeek.schedule(audio, () => {
        if (source !== 'passive' || audio.paused) audio.currentTime = at
      })
    }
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
    stopAtRef.current = null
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
    if (activeLoop) stopAtRef.current = null
    const stopAt = stopAtRef.current
    // Keep the last highlight through both timeupdate and pause at the boundary.
    if (
      stopAt !== null &&
      !audio.seeking &&
      audio.currentTime * 1000 >= stopAt
    ) {
      if (!audio.paused) audio.pause()
      return
    }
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
  })
  useEffect(() => {
    if (loaded && spot) follow(spot.ms)
  }, [loaded, spot])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    stopAtRef.current = null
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

  const playSentence = (id: number) => {
    const index = spanIndex.get(id)
    if (index === undefined) {
      return
    }
    loop.clear()
    seek(spans[index].start, { play: true })
    stopAtRef.current = spans[index].end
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
    exitRange: () => {
      if (loop.state.loop?.kind === 'range' || loop.state.pendingA !== null) {
        loop.exitRange()
      } else if (explain.openSentence) {
        explain.close()
      }
    },
    explain: () => {
      const id = spans[current]?.id
      if (id !== undefined && explain.canOpen(id)) {
        explain.explain(id)
      }
    },
  })

  const { openSentence } = explain
  const openId = openSentence?.id
  // Keep the explained sentence in view after the panel resizes the reader.
  useEffect(() => {
    if (openId === undefined) return
    const root = scrollRef.current
    const el = root?.querySelector(`[data-sentence="${openId}"]`)
    if (!root || !el) return
    const box = root.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    if (rect.top < box.top + 16 || rect.bottom > box.bottom - 16) {
      el.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
    }
  }, [openId])

  const sentenceMarks: SentenceMark[] = lesson.sentences.flatMap((s) => {
    const explained = explain.explained.has(s.id)
    return s.start !== null && (explained || favoriteIds.has(s.id))
      ? [{ id: s.id, start: s.start, text: s.text, explained }]
      : []
  })
  const pickMark = (mark: SentenceMark) => {
    seek(mark.start)
    scrollRef.current
      ?.querySelector(`[data-sentence="${mark.id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
  }

  const { loop: activeLoop, pendingA } = loop.state

  return (
    <>
      <MobileHeader title={title} />
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto] xl:grid-rows-[minmax(0,1fr)_auto]">
        <div className="relative flex min-h-0 flex-col xl:col-start-1 xl:row-start-1">
          <div
            ref={scrollRef}
            data-scroll-root
            onWheel={onManualScroll}
            onTouchMove={onManualScroll}
            className="scroll-fade min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
          >
            <article className="mx-auto max-w-180 px-6 pt-6 pb-[40dvh] md:px-10 md:pt-10 lg:pt-16">
              <h1 className="mb-6 text-2xl/tight font-extrabold text-balance select-none max-md:hidden lg:mb-8 lg:text-3xl/tight">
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
                explained={explain.explained}
                explaining={openId ?? null}
                canExplain={explain.canOpen}
                onExplain={explain.explain}
              />
            </article>
          </div>
          <ReturnToCurrent
            scrollRef={scrollRef}
            position={active?.span ?? null}
            find={findCurrent}
            onReturn={resetManualScroll}
          />
          <SentenceMarks
            marks={sentenceMarks}
            duration={lesson.duration}
            currentSentence={active?.sentence ?? -1}
            onPick={pickMark}
          />
        </div>
        {openSentence && (
          <ExplainPanel
            className="row-start-2 xl:col-start-2 xl:row-span-2 xl:row-start-1"
            sentence={openSentence}
            entry={explain.explained.get(openSentence.id)}
            request={explain.requestFor(openSentence.id)}
            canExplain={explain.canExplain}
            favorite={favoriteIds.has(openSentence.id)}
            onFavorite={
              favoritesEnabled ? () => toggleFavorites([openSentence.id]) : null
            }
            position={explain.position}
            onPrev={() => explain.step(-1)}
            onNext={() => explain.step(1)}
            onClose={explain.close}
            onExplain={() => explain.explain(openSentence.id)}
            onRegenerate={() => explain.regenerate(openSentence.id)}
            onDelete={() => explain.remove(openSentence.id)}
            onPlay={() => playSentence(openSentence.id)}
            onLoop={() => loopSentences(openSentence.id, openSentence.id)}
          />
        )}
        <div className="row-start-3 xl:col-start-1 xl:row-start-2">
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
        </div>
      </div>
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
