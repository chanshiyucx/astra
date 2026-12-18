'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  playAudio,
  useAudioClock,
  useMetadataSeek,
  usePlaying,
} from '@/components/player/use-audio'
import { useListenTracker } from '@/components/player/use-listen-tracker'
import {
  useAutoScroll,
  useLoop,
  type PlayerControls,
} from '@/components/player/use-player'
import { usePlayingLesson } from '@/components/shell/playing-lesson'
import { scrollBehavior } from '@/lib/dom'
import {
  NO_LOOP,
  prerollStart,
  resolvePreroll,
  setRangeLoop,
  stepSentence,
} from '@/lib/playback'
import {
  progressStore,
  useProgress,
  useProgressLoaded,
} from '@/lib/progress/local'
import type { ReaderLesson } from '@/lib/schema'
import {
  buildTimeline,
  type SentenceSpan,
  type TimedWord,
} from '@/lib/timeline'

function followSentence(container: HTMLElement, word: HTMLElement) {
  const view = container.getBoundingClientRect()
  const sentence = word.closest('[data-sentence]')?.getBoundingClientRect()
  // Keep the text clear of the reader's 16px edge fades.
  const edge = 16
  const usable = view.height - 2 * edge
  const target =
    sentence && sentence.height <= usable
      ? sentence
      : word.getBoundingClientRect()
  if (target.top >= view.top + edge && target.bottom <= view.bottom - edge)
    return

  const inset = Math.min(24, (view.height - target.height) / 2)
  container.scrollBy({
    top: target.top - view.top - inset,
    behavior: scrollBehavior(),
  })
}

type PositionSource = 'playback' | 'seek' | 'passive'

function useLessonProgress(lessonId: string) {
  const loaded = useProgressLoaded()
  const spot = useProgress((state) => state.lessons[lessonId])
  /** Start (ms) of the sentence last shown; undefined in the intro. */
  const sentenceStart = useRef<number | undefined>(undefined)

  // An explicit play or seek can reclaim focus from another device even
  // within the same sentence. The store skips writes when neither changed.
  const rememberPosition = (position?: number) => {
    if (!loaded) return
    const next = position ?? sentenceStart.current
    const state = progressStore.getState()
    if (next === undefined) {
      state.setLesson(lessonId)
    } else {
      state.saveLesson(lessonId, next)
    }
  }

  const recordPosition = (
    start: number | undefined,
    source: PositionSource,
  ) => {
    const changed = start !== sentenceStart.current
    sentenceStart.current = start
    if (
      source === 'seek' ||
      (source === 'playback' && changed && start !== undefined)
    ) {
      // Seeking into the intro explicitly resets a previously saved sentence.
      rememberPosition(start ?? 0)
    }
  }

  return {
    spot: loaded ? spot : undefined,
    sentenceStart,
    rememberPosition,
    recordPosition,
  }
}

function useLessonLoop(
  lessonId: string,
  spans: SentenceSpan[],
  playing: boolean,
) {
  const saved = useProgress((state) => state.loops[lessonId])
  const loop = useLoop(spans.length, (range) => {
    if (!progressStore.persist.hasHydrated()) return
    progressStore.getState().saveLoop(
      lessonId,
      range && {
        firstMs: spans[range.first].start,
        lastMs: spans[range.last].start,
      },
    )
  })

  // Match exact sentence boundaries. A changed alignment can invalidate either end.
  const restore = useEffectEvent(() => {
    if (!saved) return
    const { range } = saved
    loop.restoreRange(
      range
        ? setRangeLoop(
            spans.findIndex((span) => span.start === range.firstMs),
            spans.findIndex((span) => span.start === range.lastMs),
            spans.length,
          )
        : NO_LOOP,
    )
  })
  useEffect(() => {
    if (!playing) restore()
  }, [saved, playing])
  return loop
}

export function useLessonPlayback(lessonId: string, lesson: ReaderLesson) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const playing = usePlaying(audioRef)
  usePlayingLesson(playing ? lessonId : null)

  useListenTracker(audioRef, () => lessonId)

  const { wordAt, spans, spanIndex, matchesSentence } = buildTimeline(
    lesson.sentences,
  )
  const loop = useLessonLoop(lessonId, spans, playing)
  const metadataSeek = useMetadataSeek()

  const targetRef = useRef<number | null>(null)
  // Where single-sentence Play stops (ms); cleared by any seek or loop.
  // `reached` marks the stop as done, so playing on from outside the page
  // (media keys, the system's controls) is not paused again.
  const stopRef = useRef<{ at: number; reached: boolean } | null>(null)
  const [active, setActive] = useState<TimedWord>()
  const current = active?.span ?? 0

  const findCurrent = (container: HTMLDivElement) =>
    container.querySelector<HTMLElement>('[data-current]')
  const { onManualScroll, holdScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    active,
    findCurrent,
    { picking: loop.state.pick !== null, follow: followSentence },
  )

  const { spot, sentenceStart, rememberPosition, recordPosition } =
    useLessonProgress(lessonId)
  const highlight = (word: TimedWord | undefined, source: PositionSource) => {
    setActive(word)
    recordPosition(word && spans[word.span].start, source)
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
    stopRef.current = null
    const word = positionAudio(audio, ms, restore ? 'passive' : 'seek', exact)
    // Only an explicit seek outside A–B exits it. Progress sync is independent.
    if (!restore || loop.getLoop()?.kind !== 'range')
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
    if (activeLoop) stopRef.current = null
    const stop = stopRef.current
    if (stop && !audio.seeking && audio.currentTime * 1000 >= stop.at) {
      // Keep the last highlight through both timeupdate and pause at the boundary.
      if (audio.paused) {
        stop.reached = true
        return
      }
      if (!stop.reached) {
        audio.pause()
        return
      }
      stopRef.current = null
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
      (audio.readyState >= 1 && matchesSentence(ms, sentenceStart.current))
    ) {
      return
    }
    seek(ms, { restore: true })
  })
  useEffect(() => {
    if (spot) follow(spot.ms)
  }, [spot])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    stopRef.current = null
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
    stopRef.current = { at: spans[index].end, reached: false }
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

  const pickSentence = (id: number) => {
    const index = spanIndex.get(id)
    const range = index === undefined ? null : loop.pick(index)
    if (range) seek(spans[range.first].start, { play: true })
  }

  const controls: PlayerControls = {
    togglePlay,
    prev: () => jumpSentence(-1),
    next: () => jumpSentence(1),
    ...loop.controls(current, holdScroll),
  }

  return {
    active,
    currentId: spans[current]?.id,
    spanIndex,
    seek,
    playSentence,
    loopSentences,
    pickSentence,
    dismissRange: loop.dismissRange,
    scroll: { scrollRef, findCurrent, onManualScroll, resetManualScroll },
    player: {
      audioRef,
      playing,
      spans,
      controls,
      loopState: loop.state,
      initialDuration: lesson.duration / 1000,
      onSeek: (ms: number) => seek(ms, { exact: true }),
    },
  }
}
