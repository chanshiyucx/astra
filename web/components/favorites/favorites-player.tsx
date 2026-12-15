'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { FavoritesList } from '@/components/favorites/favorites-list'
import { ImmersiveOverlay } from '@/components/player/immersive-overlay'
import { SegmentedPlayerBar } from '@/components/player/player-bar'
import { ReaderScroll } from '@/components/player/reader-scroll'
import { ReturnToCurrent } from '@/components/player/return-to-current'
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
  usePlayerKeys,
  type PlayerControls,
} from '@/components/player/use-player'
import { usePlayingLesson } from '@/components/shell/nav'
import { scrollBehavior } from '@/lib/dom'
import type { FavoriteLesson, FavoriteSentence } from '@/lib/favorites/model'
import {
  favoriteGroupId,
  spotOf,
  startingPlace,
  type FavoriteItem,
  type FavoriteSection,
} from '@/lib/favorites/playlist'
import {
  GAP_MS,
  nextAfter,
  prerollStart,
  resolvePreroll,
  stepSentence,
} from '@/lib/playback'
import { count } from '@/lib/plural'
import { progressStore } from '@/lib/progress/local'
import { indexAt } from '@/lib/timeline'

type Props = {
  sections: FavoriteSection[]
  items: FavoriteItem[]
  kept: Set<FavoriteSentence>
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
}

function useGapTimer() {
  const timerRef = useRef<number | null>(null)
  const [resting, setResting] = useState(false)

  const cancel = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
      setResting(false)
    }
  }

  // Next.js preserves playback state when hiding the route.
  const onHide = useEffectEvent(cancel)
  useEffect(() => () => onHide(), [])

  const schedule = (callback: () => void) => {
    cancel()
    setResting(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setResting(false)
      callback()
    }, GAP_MS)
  }

  return {
    resting,
    isActive: () => timerRef.current !== null,
    schedule,
    cancel,
  }
}

function wordAt(item: FavoriteItem, ms: number): number {
  const k = indexAt(item.starts, ms)
  return k < 0 ? -1 : item.words[k]
}

function savedPlace(items: FavoriteItem[]) {
  const state = progressStore.getState()
  return startingPlace(items, {
    lesson: state.lesson?.id ?? null,
    favorites: state.favorites?.spot ?? null,
  })
}

function useFavoritesReveal(
  items: FavoriteItem[],
  listRef: RefObject<HTMLDivElement | null>,
  onRestore: (i: number | null) => void,
  onJump: (i: number) => void,
) {
  const reveal = (i: number, smooth: boolean) => {
    const behavior = smooth ? scrollBehavior() : 'instant'
    if (i === 0 || items[i - 1].lesson !== items[i].lesson) {
      document
        .getElementById(favoriteGroupId(items[i].lesson.id))
        ?.scrollIntoView({ block: 'start', behavior })
    } else {
      listRef.current
        ?.querySelector(`[data-row="${i}"]`)
        ?.scrollIntoView({ block: 'center', behavior })
    }
  }

  // Re-read the saved spot when a retained route becomes visible. Merely
  // revealing a sentence must never give old local progress a fresh timestamp.
  const open = useEffectEvent(() => {
    const i = savedPlace(items)
    onRestore(i)
    if (i !== null) reveal(i, false)
  })
  const jump = useEffectEvent((lesson: string) => {
    const first = items.findIndex((it) => it.lesson.id === lesson)
    if (first < 0) return
    onJump(first)
    reveal(first, true)
  })
  useEffect(() => {
    open()
    return progressStore.subscribe((state, prev) => {
      if (state.jump && state.jump !== prev.jump) jump(state.jump.lesson)
    })
  }, [])
}

export function FavoritesPlayer({ sections, items, kept, onToggle }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dismissExplanation = useRef<(() => void) | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const gap = useGapTimer()
  const playing = usePlaying(audioRef) || gap.resting
  const metadataSeek = useMetadataSeek()

  const [cur, setCur] = useState(() => savedPlace(items))
  const curRef = useRef(cur)
  const displayedFavorite = cur === null ? null : items[cur].lesson.id
  usePlayingLesson(playing ? displayedFavorite : null)
  useEffect(() => {
    progressStore.setState({ displayedFavorite })
    return () => {
      progressStore.setState({ displayedFavorite: null })
    }
  }, [displayedFavorite])
  const [word, setWord] = useState(-1)
  const loop = useLoop(items.length)
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)

  useListenTracker(audioRef, () => {
    const i = curRef.current
    return i === null ? null : (items[i]?.lesson.id ?? null)
  })

  const position = cur === null ? null : `${cur}:${word}`
  const findCurrentSentence = (container: HTMLDivElement) =>
    cur === null
      ? null
      : container.querySelector<HTMLElement>(`[data-sentence="${cur}"]`)
  const findCurrent = (container: HTMLDivElement) =>
    cur === null
      ? null
      : (container.querySelector<HTMLElement>('[data-current]') ??
        findCurrentSentence(container))
  const { onManualScroll, holdScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    position,
    findCurrent,
    { picking: loop.state.pick !== null, skipInitial: true },
  )

  const go = (
    i: number,
    {
      play = true,
      targetMs,
      resetScroll = true,
    }: {
      play?: boolean
      targetMs?: number
      resetScroll?: boolean
    } = {},
  ) => {
    const audio = audioRef.current
    const item = items[i]
    if (!audio || !item) return
    gap.cancel()
    metadataSeek.cancel()
    const target = targetMs ?? item.start
    const at = prerollStart(target) / 1000
    targetRef.current = target
    curRef.current = i
    setCur(i)
    progressStore.getState().saveFavorite(spotOf(item))
    setWord(wordAt(item, target))
    if (resetScroll) resetManualScroll()
    const scheduleSeek = () =>
      metadataSeek.schedule(audio, () => {
        audio.currentTime = at
      })
    if (srcRef.current !== item.lesson.audio) {
      // Start buffering near the seek target.
      srcRef.current = item.lesson.audio
      audio.src = `${item.lesson.audio}#t=${at}`
      scheduleSeek()
    } else {
      audio.currentTime = at
      if (audio.readyState < 1) scheduleSeek()
    }
    if (play) playAudio(audio)
    loop.follow(i)
  }

  const finished = (audio: HTMLAudioElement, i: number) => {
    audio.pause()
    const stop = () => {
      audio.removeAttribute('src')
      audio.load()
      srcRef.current = null
      curRef.current = null
      setCur(null)
      setWord(-1)
      progressStore.getState().saveFavorite(null)
    }
    if (nextAfter(i, loop.getLoop()) >= items.length) {
      stop()
      return
    }

    gap.schedule(() => {
      // Loop controls remain active during the pause between sentences.
      const next = nextAfter(i, loop.getLoop())
      if (next < items.length) {
        go(next, { resetScroll: !loop.isPicking() })
      } else {
        stop()
      }
    })
  }

  useAudioClock(audioRef, (audio, ended) => {
    const i = curRef.current
    const item = i === null ? undefined : items[i]
    if (
      i === null ||
      !item ||
      srcRef.current !== item.lesson.audio ||
      audio.readyState < 1
    ) {
      return
    }
    const ms = audio.currentTime * 1000
    // The playhead can report 0 until the fragment seek completes.
    const { time, inPreroll } = resolvePreroll(ms, targetRef.current, false)
    if (!inPreroll) {
      targetRef.current = null
    }
    if (
      !gap.isActive() &&
      (ended ||
        (!audio.paused && !audio.seeking && !inPreroll && ms >= item.end))
    ) {
      finished(audio, i)
    } else {
      setWord(wordAt(item, time))
    }
  })

  const isPlaying = () => {
    const audio = audioRef.current
    return (audio !== null && !audio.paused) || gap.isActive()
  }

  // Both hold auto-scroll briefly so it doesn't yank the section heading off-screen.
  useFavoritesReveal(
    items,
    listRef,
    (i) => {
      if (curRef.current === i) return
      curRef.current = i
      srcRef.current = null
      targetRef.current = null
      setCur(i)
      setWord(-1)
      if (i !== null) loop.follow(i)
      onManualScroll()
    },
    (first) => {
      go(first, { play: isPlaying() })
      onManualScroll()
    },
  )

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const i = curRef.current
    if (gap.isActive()) {
      gap.cancel()
    } else if (i === null || srcRef.current !== items[i].lesson.audio) {
      go(i ?? 0)
    } else if (audio.paused) {
      if (audio.currentTime * 1000 >= items[i].end) {
        const next = nextAfter(i, loop.getLoop())
        go(next < items.length ? next : i)
      } else {
        progressStore.getState().saveFavorite(spotOf(items[i]))
        playAudio(audio)
      }
    } else {
      audio.pause()
    }
  }

  const step = (direction: -1 | 1) => {
    const audio = audioRef.current
    const i = curRef.current
    if (!audio || i === null) {
      go(0, { play: false })
      return
    }
    const elapsed =
      srcRef.current === items[i].lesson.audio
        ? audio.currentTime * 1000 - items[i].start
        : 0
    const target = stepSentence(
      i,
      elapsed,
      direction,
      items.length,
      loop.getLoop(),
    )
    go(target, { play: isPlaying() })
  }

  const controls: PlayerControls = {
    togglePlay,
    prev: () => step(-1),
    next: () => step(1),
    toggleSentenceLoop: () => loop.toggleSentence(curRef.current),
    pickRange: () => {
      holdScroll()
      loop.startPick()
    },
    markA: () => loop.markA(curRef.current),
    markB: () => loop.markB(curRef.current),
    exitRange: loop.exitRange,
  }

  usePlayerKeys({
    ...controls,
    toggleFavorite: () => {
      const i = curRef.current
      if (i !== null) {
        void onToggle(items[i].lesson, [items[i].sentence.id])
      }
    },
    escape: () => {
      const { loop: current, pick } = loop.state
      if (current?.kind === 'range' || pick) {
        loop.exitRange()
      } else if (dismissExplanation.current) {
        dismissExplanation.current()
      } else {
        return false
      }
      return true
    },
  })

  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ReaderScroll
          ref={scrollRef}
          onManualScroll={onManualScroll}
          className="pt-2"
        >
          <h1 className="flex items-baseline gap-3 text-2xl/tight font-extrabold select-none max-md:hidden lg:text-3xl/tight immersive:hidden">
            Favorites
            <span className="font-mono text-sm font-normal text-subtle">
              {count(kept.size, 'sentence')}
            </span>
          </h1>
          <FavoritesList
            listRef={listRef}
            dismissRef={dismissExplanation}
            sections={sections}
            items={items}
            kept={kept}
            cur={cur}
            word={word}
            loopState={loop.state}
            onPick={(i, targetMs) => go(i, { targetMs })}
            onToggle={onToggle}
            onLoopSelection={(first, last) => {
              loop.setRange(first, last)
              go(first)
            }}
            onPickEnd={(i) => {
              const range = loop.pick(i)
              if (range) go(range.first)
            }}
          />
        </ReaderScroll>
        <ReturnToCurrent
          scrollRef={scrollRef}
          position={cur}
          find={findCurrentSentence}
          onReturn={resetManualScroll}
        />
      </div>

      <div className="contents immersive:hidden">
        <SegmentedPlayerBar
          total={items.length}
          current={cur}
          playing={playing}
          loopState={loop.state}
          controls={controls}
          onPick={go}
        />
      </div>
      <ImmersiveOverlay playing={playing} loopState={loop.state} />
      <audio ref={audioRef} preload="none" />
    </>
  )
}
