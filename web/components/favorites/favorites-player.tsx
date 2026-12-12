'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { FavoritesList } from '@/components/favorites/favorites-list'
import { SegmentedPlayerBar } from '@/components/player/player-bar'
import { useListenTracker } from '@/components/player/use-listen-tracker'
import {
  playAudio,
  useAudioClock,
  useAutoScroll,
  useLoop,
  useMetadataSeek,
  usePlayerKeys,
  usePlaying,
} from '@/components/player/use-player'
import type { FavoriteLesson } from '@/lib/favorites/model'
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
import { progressStore, type FavoritesJump } from '@/lib/progress'
import type { Sentence } from '@/lib/schema'
import { indexAt } from '@/lib/timeline'

type Props = {
  sections: FavoriteSection[]
  items: FavoriteItem[]
  kept: Set<Sentence>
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

function useFavoritesReveal({
  items,
  listRef,
  startAt,
  jumpN,
  curRef,
  onJumpToFirst,
}: {
  items: FavoriteItem[]
  listRef: RefObject<HTMLDivElement | null>
  startAt: number | null
  jumpN: number
  curRef: RefObject<number | null>
  onJumpToFirst: (first: number, mode: FavoritesJump['mode']) => void
}) {
  const reveal = (i: number, smooth: boolean) => {
    const behavior = smooth ? 'smooth' : 'instant'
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

  // Next.js reruns effects when revealing a route.
  const opened = useRef(false)
  const open = useEffectEvent(() => {
    if (startAt !== null) {
      reveal(startAt, false)
      progressStore
        .getState()
        .saveFavorite(spotOf(items[startAt]), { preserveLessonFocus: true })
    }
  })
  useEffect(() => {
    if (!opened.current) {
      opened.current = true
      open()
    }
  }, [])

  const handledJump = useRef(jumpN)
  const handleJump = useEffectEvent((jump: FavoritesJump | null) => {
    if (!jump || jump.n === handledJump.current) {
      return
    }
    handledJump.current = jump.n
    const first = items.findIndex((it) => it.lesson.id === jump.lesson)
    if (first < 0) {
      return
    }
    const i = curRef.current
    if (
      jump.mode === 'keep' &&
      i !== null &&
      items[i].lesson.id === jump.lesson
    ) {
      reveal(i, false)
      return
    }
    onJumpToFirst(first, jump.mode)
    reveal(first, jump.mode === 'first')
  })

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) {
        handleJump(progressStore.getState().jump)
      }
    })
    const unsubscribe = progressStore.subscribe((state) =>
      handleJump(state.jump),
    )
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
}

export function FavoritesPlayer({ sections, items, kept, onToggle }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const gap = useGapTimer()
  const playing = usePlaying(audioRef) || gap.resting
  const metadataSeek = useMetadataSeek()

  const [{ startAt, jumpN }] = useState(() => {
    const state = progressStore.getState()
    return {
      startAt: startingPlace(items, state),
      jumpN: state.jump?.n ?? 0,
    }
  })
  const curRef = useRef<number | null>(startAt)
  const [cur, setCur] = useState<number | null>(startAt)
  const [word, setWord] = useState(-1)
  const loop = useLoop(items.length)
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)

  useListenTracker(audioRef, () => {
    const i = curRef.current
    return i === null ? null : (items[i]?.lesson.id ?? null)
  })

  const { onManualScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    cur === null ? null : `${cur}:${word}`,
    (container) =>
      container.querySelector<HTMLElement>('[data-current]') ??
      container.querySelector<HTMLElement>(`[data-sentence="${cur}"]`),
    true,
  )

  const go = (
    i: number,
    {
      play = true,
      targetMs,
      preserveLessonFocus = false,
    }: {
      play?: boolean
      targetMs?: number
      preserveLessonFocus?: boolean
    } = {},
  ) => {
    const audio = audioRef.current
    const item = items[i]
    if (!audio || !item) {
      return
    }
    gap.cancel()
    metadataSeek.cancel()
    const target = targetMs ?? item.start
    const at = prerollStart(target) / 1000
    targetRef.current = target
    curRef.current = i
    setCur(i)
    progressStore.getState().saveFavorite(spotOf(item), { preserveLessonFocus })
    const k = indexAt(item.starts, target)
    setWord(k < 0 ? -1 : item.words[k])
    resetManualScroll()
    if (srcRef.current !== item.lesson.audio) {
      // Start buffering near the seek target.
      srcRef.current = item.lesson.audio
      audio.src = `${item.lesson.audio}#t=${at}`
      metadataSeek.schedule(audio, () => {
        audio.currentTime = at
      })
    } else {
      audio.currentTime = at
    }
    if (play) {
      playAudio(audio)
    }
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
        go(next)
      } else {
        stop()
      }
    })
  }

  useAudioClock(audioRef, (audio, ended) => {
    const i = curRef.current
    const item = i === null ? undefined : items[i]
    if (i === null || !item || audio.readyState < 1) {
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
      const k = indexAt(item.starts, time)
      setWord(k < 0 ? -1 : item.words[k])
    }
  })

  useFavoritesReveal({
    items,
    listRef,
    startAt,
    jumpN,
    curRef,
    onJumpToFirst: (first, mode) => {
      const audio = audioRef.current
      const playingNow = (audio !== null && !audio.paused) || gap.isActive()
      go(first, { play: playingNow, preserveLessonFocus: mode === 'keep' })
      // Hold auto-scroll briefly so it doesn't yank the section heading off-screen.
      onManualScroll()
    },
  })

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
    const target = stepSentence(
      i,
      audio.currentTime * 1000 - items[i].start,
      direction,
      items.length,
      loop.getLoop(),
    )
    go(target, { play: !audio.paused || gap.isActive() })
  }

  usePlayerKeys({
    togglePlay,
    prev: () => step(-1),
    next: () => step(1),
    toggleSentenceLoop: () => loop.toggleSentence(curRef.current),
    markA: () => loop.markA(curRef.current),
    markB: () => loop.markB(curRef.current),
    toggleFavorite: () => {
      const i = curRef.current
      if (i !== null) {
        void onToggle(items[i].lesson, [items[i].sentence.id])
      }
    },
    exitRange: loop.exitRange,
  })

  const { loop: activeLoop } = loop.state

  return (
    <>
      <div
        ref={scrollRef}
        onWheel={onManualScroll}
        onTouchMove={onManualScroll}
        className="scroll-fade min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
      >
        <article className="mx-auto max-w-180 px-6 pt-2 pb-10 md:px-10 md:pt-6">
          <FavoritesList
            listRef={listRef}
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
          />
        </article>
      </div>

      <SegmentedPlayerBar
        playing={playing}
        total={items.length}
        current={cur}
        loop={activeLoop?.kind ?? null}
        range={activeLoop?.kind === 'range' ? activeLoop : null}
        onPick={go}
        onTogglePlay={togglePlay}
        onPrevSentence={() => step(-1)}
        onNextSentence={() => step(1)}
        onToggleLoop={() => loop.toggleSentence(curRef.current)}
        awaitingEnd={loop.state.pendingA !== null}
        onMarkA={() => loop.markA(curRef.current)}
        onMarkB={() => loop.markB(curRef.current)}
        onExitRange={loop.exitRange}
      />
      <audio ref={audioRef} preload="none" />
    </>
  )
}
