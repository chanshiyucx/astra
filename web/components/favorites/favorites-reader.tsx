'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import {
  callFavorites,
  useFavoritesContext,
} from '@/components/favorites-provider'
import { TokenUnlock } from '@/components/favorites/token-unlock'
import { favoritesGroupId } from '@/components/lesson-nav'
import { PlayerControls, usePlaying } from '@/components/reader/player-bar'
import { usePlayerKeys } from '@/components/reader/player-keys'
import {
  SelectionButton,
  SelectionPill,
  SentenceText,
  useSentenceSelection,
} from '@/components/reader/transcript'
import type { Sentence } from '@/lib/content'
import {
  placeFavorites,
  toggleChange,
  type FavoriteLesson,
} from '@/lib/favorites'
import {
  useProgress,
  useProgressLoaded,
  type FavoritesJump,
  type FavoriteSpot,
} from '@/lib/progress'
import { indexAt } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

/** Start a little before a sentence so its onset is not clipped (as the lesson page does). */
const PREROLL_MS = 150
/** "Previous" restarts the current sentence if it has played this long. */
const RESTART_SENTENCE_MS = 1000
/** After the reader scrolls by hand, stop following the audio for this long. */
const MANUAL_SCROLL_HOLD_MS = 4000
/** Silence between one sentence and the next (or the same one again, when looping), to breathe. */
const GAP_MS = 800

/** One favorite sentence in the list, with what playing it needs. */
type Item = {
  lesson: FavoriteLesson
  sentence: Sentence
  start: number
  end: number
  /** Start times of the spoken words, and each one's index in `sentence.words`. */
  starts: number[]
  words: number[]
}

/** Indexes into the list: one sentence (R), or a run of them (A-B). */
type Loop = { kind: 'sentence' | 'range'; first: number; last: number }

/** Where an item is, for the saved progress. */
function spotOf(item: Item): FavoriteSpot {
  return {
    lesson: item.lesson.id,
    sentence: item.sentence.id,
    text: item.sentence.text,
  }
}

/**
 * The saved place in the list: that sentence, found by id and text or by text alone; if it is
 * no longer a favorite, the one after it (lesson slugs sort in catalog order).
 */
function findSpot(items: Item[], spot: FavoriteSpot | null): number | null {
  if (!spot) {
    return null
  }
  const at = (match: (it: Item) => boolean) => {
    const i = items.findIndex(match)
    return i < 0 ? null : i
  }
  return (
    at(
      (it) =>
        it.lesson.id === spot.lesson &&
        it.sentence.id === spot.sentence &&
        it.sentence.text === spot.text,
    ) ??
    at(
      (it) => it.lesson.id === spot.lesson && it.sentence.text === spot.text,
    ) ??
    at(
      (it) =>
        it.lesson.id > spot.lesson ||
        (it.lesson.id === spot.lesson && it.sentence.id > spot.sentence),
    )
  )
}

/**
 * Where the list opens. With favorites in the lesson in focus: the saved place if it is in that
 * lesson, else its first one. Without: the saved place, else nowhere (the top).
 */
function startingPlace(
  items: Item[],
  {
    lesson,
    favorites,
  }: { lesson: string | null; favorites: FavoriteSpot | null },
): number | null {
  const spot = findSpot(items, favorites)
  const first = items.findIndex((it) => it.lesson.id === lesson)
  if (first < 0) {
    return spot
  }
  return spot !== null && items[spot].lesson.id === lesson ? spot : first
}

/** What plays after item `i`: itself again, back to A, or the next one (past the end: none). */
function after(i: number, loop: Loop | null): number {
  if (loop?.kind === 'sentence') {
    return i
  }
  return loop?.kind === 'range' && i >= loop.last ? loop.first : i + 1
}

/** Which sentences the list holds, in order. */
function signature(groups: FavoriteLesson[]): string {
  return groups
    .map((g) => `${g.id}:${g.sentences.map((s) => s.id).join(',')}`)
    .join('|')
}

function toItem(lesson: FavoriteLesson, sentence: Sentence): Item {
  const timed = sentence.words.flatMap((w, i) =>
    w.start == null ? [] : [{ start: w.start, end: w.end, i }],
  )
  return {
    lesson,
    sentence,
    start: sentence.start ?? timed[0]?.start ?? 0,
    end: sentence.end ?? timed.at(-1)?.end ?? sentence.start ?? 0,
    starts: timed.map((w) => w.start),
    words: timed.map((w) => w.i),
  }
}

/**
 * Every favorite sentence as one list, by lesson. Playing goes through them in order across
 * lessons: one <audio> moves between the lessons' files and only plays each sentence's stretch,
 * so the browser fetches just those parts (HTTP Range).
 */
export function FavoritesReader() {
  const { status, tryToken, saved, favorites, change } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [groups, setGroups] = useState<FavoriteLesson[] | null>(null)
  const [failed, setFailed] = useState(false)

  // Fetched after any change still being saved, so the list includes it. Again each time the
  // page is shown: Next keeps it mounted while another page is open, and favorites may change there.
  useEffect(() => {
    if (status !== 'ready') {
      return
    }
    let live = true
    saved()
      .then(() => callFavorites('/sentences'))
      .then(
        (body) => {
          if (live) {
            const next = body as FavoriteLesson[]
            setGroups((prev) =>
              prev && signature(prev) === signature(next) ? prev : next,
            )
          }
        },
        (e: unknown) => {
          console.error(e)
          if (live) {
            setFailed(true)
          }
        },
      )
    return () => {
      live = false
    }
  }, [status, saved])

  const items = useMemo(
    () => groups?.flatMap((g) => g.sentences.map((s) => toItem(g, s))) ?? [],
    [groups],
  )

  // A sentence taken out stays in the list, dimmed, until the page is reloaded: it can be put back.
  const kept = useMemo(() => {
    const set = new Set<Sentence>()
    for (const g of groups ?? []) {
      const placed = placeFavorites(favorites.lessons[g.id] ?? [], g.sentences)
      g.sentences.forEach((s) => placed.has(s.id) && set.add(s))
    }
    return set
  }, [groups, favorites])

  const toggle = useCallback(
    (lesson: FavoriteLesson, ids: number[]) =>
      change(lesson.id, (stored) =>
        toggleChange(lesson.id, stored, lesson.sentences, ids),
      ),
    [change],
  )

  if (status === 'off') {
    return <Notice>这个网站没有开启收藏。</Notice>
  }
  if (status === 'locked') {
    return (
      <div className="flex flex-1 items-center justify-center px-6 pb-16">
        <TokenUnlock onSubmit={tryToken} />
      </div>
    )
  }
  if (failed) {
    return <Notice>收藏没有加载出来，请刷新再试。</Notice>
  }
  if (!groups || !loaded) {
    return <ListSkeleton />
  }
  if (items.length === 0) {
    return (
      <Notice>
        还没有收藏的句子。在课文里选中句子点「收藏」，或在播放时按 F。
      </Notice>
    )
  }
  return (
    // A different list starts a fresh player: positions and loops are indexes into it.
    <Player
      key={signature(groups)}
      groups={groups}
      items={items}
      kept={kept}
      onToggle={toggle}
    />
  )
}

type PlayerProps = {
  groups: FavoriteLesson[]
  items: Item[]
  /** The sentences still favorited. */
  kept: Set<Sentence>
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
}

function Player({ groups, items, kept, onToggle }: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const manualScrollAt = useRef(0)
  const audioPlaying = usePlaying(audioRef)
  // In the pause between two sentences: the audio is stopped, but playback is still on.
  const gapRef = useRef<number | null>(null)
  const [resting, setResting] = useState(false)
  const playing = audioPlaying || resting
  const cancelGap = useCallback(() => {
    if (gapRef.current !== null) {
      window.clearTimeout(gapRef.current)
      gapRef.current = null
      setResting(false)
    }
  }, [])

  // Refs for the frame loop; state mirrors them for rendering. The cursor starts where the
  // saved progress puts it, paused and with nothing loaded yet.
  const [startAt] = useState(() => startingPlace(items, useProgress.getState()))
  const curRef = useRef<number | null>(startAt)
  const [cur, setCurState] = useState<number | null>(startAt)
  const loopRef = useRef<Loop | null>(null)
  const [loop, setLoopState] = useState<Loop | null>(null)
  const [pendingA, setPendingA] = useState<number | null>(null)
  const [word, setWord] = useState(-1)
  // The lesson file the audio has loaded, and where the last seek was aimed (see the lesson page).
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)

  /** Move the cursor and keep the place; `focus` also makes its lesson the one in focus. */
  const setCur = useCallback(
    (i: number | null, focus = true) => {
      curRef.current = i
      setCurState(i)
      const { saveFavorite, setLesson } = useProgress.getState()
      saveFavorite(i === null ? null : spotOf(items[i]))
      if (i !== null && focus) {
        setLesson(items[i].lesson.id)
      }
    },
    [items],
  )
  const setLoop = useCallback((next: Loop | null) => {
    loopRef.current = next
    setLoopState(next)
  }, [])

  // Next keeps a page it leaves mounted, hidden (for going back): stop the sound when it does.
  useEffect(() => {
    const audio = audioRef.current
    return () => {
      audio?.pause()
      if (gapRef.current !== null) {
        window.clearTimeout(gapRef.current)
        gapRef.current = null
        setResting(false)
      }
    }
  }, [])

  /**
   * Go to item `i`, at `ms` (a word) or its start, a little early; play if asked. `quiet`
   * leaves the lesson in focus alone (moves the page makes on its own, not the reader's).
   */
  const go = useCallback(
    (i: number, play: boolean, ms?: number, quiet = false) => {
      const audio = audioRef.current
      const item = items[i]
      if (!audio || !item) {
        return
      }
      cancelGap()
      const target = ms ?? item.start
      const at = Math.max(0, target - PREROLL_MS) / 1000
      targetRef.current = target
      setCur(i, !quiet)
      manualScrollAt.current = 0
      if (srcRef.current !== item.lesson.audio) {
        // Another lesson: load its file from this point (media fragment), not from the start.
        srcRef.current = item.lesson.audio
        audio.src = `${item.lesson.audio}#t=${at}`
        audio.addEventListener(
          'loadedmetadata',
          () => {
            audio.currentTime = at
          },
          { once: true },
        )
      } else {
        audio.currentTime = at
      }
      if (play) {
        void audio.play()
      }
      // Leaving the loop's sentences ends it; the sentence loop follows along.
      const l = loopRef.current
      if (l?.kind === 'sentence' && l.first !== i) {
        setLoop({ kind: 'sentence', first: i, last: i })
      } else if (l?.kind === 'range' && (i < l.first || i > l.last)) {
        setLoop(null)
      }
    },
    [items, setCur, setLoop, cancelGap],
  )

  /** At the end of item `i`: repeat, move on, or stop after the last one. */
  const finished = useCallback(
    (i: number) => {
      const audio = audioRef.current!
      const next = after(i, loopRef.current)
      audio.pause()
      if (next < items.length) {
        setResting(true)
        gapRef.current = window.setTimeout(() => {
          gapRef.current = null
          setResting(false)
          go(next, true)
        }, GAP_MS)
      } else {
        // The end of the list: stop, and stop the download too.
        audio.removeAttribute('src')
        audio.load()
        srcRef.current = null
        setCur(null)
        setWord(-1)
      }
    },
    [items, go, setCur],
  )

  /** Bring item `i` into view: its lesson's heading if it is the first there, else the row. */
  const reveal = useCallback(
    (i: number, smooth: boolean) => {
      const behavior = smooth ? 'smooth' : 'instant'
      if (i === 0 || items[i - 1].lesson !== items[i].lesson) {
        document
          .getElementById(favoritesGroupId(items[i].lesson.id))
          ?.scrollIntoView({ block: 'start', behavior })
      } else {
        listRef.current
          ?.querySelector(`[data-row="${i}"]`)
          ?.scrollIntoView({ block: 'center', behavior })
      }
    },
    [items],
  )

  // Open at the starting place, and keep it as the place from now on. Once: the effect runs
  // again each time Next shows the page, and by then the reader may have moved on.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) {
      return
    }
    opened.current = true
    if (startAt !== null) {
      reveal(startAt, false)
      useProgress.getState().saveFavorite(spotOf(items[startAt]))
    }
  }, [startAt, items, reveal])

  // Requests to go to a lesson (lib/progress.ts), including one made while the page was hidden.
  const handledJump = useRef(useProgress.getState().jump?.n ?? 0)
  useEffect(() => {
    const handle = (jump: FavoritesJump | null) => {
      if (!jump || jump.n === handledJump.current) {
        return
      }
      handledJump.current = jump.n
      const first = items.findIndex((it) => it.lesson.id === jump.lesson)
      const i = curRef.current
      // A lesson without favorites leaves the list where it was.
      if (first < 0) {
        return
      }
      if (
        jump.mode === 'keep' &&
        i !== null &&
        items[i].lesson.id === jump.lesson
      ) {
        reveal(i, false)
        return
      }
      const audio = audioRef.current
      const playingNow =
        (audio !== null && !audio.paused) || gapRef.current !== null
      go(first, playingNow, undefined, jump.mode === 'keep')
      reveal(first, jump.mode === 'first')
    }
    queueMicrotask(() => handle(useProgress.getState().jump))
    return useProgress.subscribe((state) => handle(state.jump))
  }, [items, go, reveal])

  // Every frame: the word playing now, and the end of the sentence.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      const i = curRef.current
      if (audio && i !== null && items[i] && audio.readyState >= 1) {
        const item = items[i]
        const ms = audio.currentTime * 1000
        const target = targetRef.current
        const inPreroll = target !== null && ms < target
        if (!inPreroll) {
          targetRef.current = null
        }
        if (!audio.paused && !audio.seeking && !inPreroll && ms >= item.end) {
          finished(i)
        } else {
          const k = indexAt(item.starts, inPreroll ? target : ms)
          setWord(k < 0 ? -1 : item.words[k])
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [items, finished])

  // Keep the current word in the comfortable middle of the view.
  useEffect(() => {
    const container = scrollRef.current
    if (
      cur === null ||
      !container ||
      Date.now() - manualScrollAt.current < MANUAL_SCROLL_HOLD_MS
    ) {
      return
    }
    const el =
      container.querySelector<HTMLElement>('[data-current]') ??
      container.querySelector<HTMLElement>(`[data-sentence="${cur}"]`)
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
  }, [cur, word])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const i = curRef.current
    if (gapRef.current !== null) {
      // Pausing between sentences: stay before the next one.
      cancelGap()
    } else if (i === null || !srcRef.current) {
      // Nothing loaded yet: start at the cursor, else the top.
      go(i ?? 0, true)
    } else if (audio.paused) {
      // Stopped in the pause after a sentence: go on to the next one rather than past its end.
      if (audio.currentTime * 1000 >= items[i].end) {
        const next = after(i, loopRef.current)
        go(next < items.length ? next : i, true)
      } else {
        void audio.play()
      }
    } else {
      audio.pause()
    }
  }, [items, go, cancelGap])

  const step = useCallback(
    (direction: -1 | 1) => {
      const audio = audioRef.current
      const i = curRef.current
      if (!audio || i === null) {
        go(0, false)
        return
      }
      const restart =
        direction < 0 &&
        audio.currentTime * 1000 - items[i].start > RESTART_SENTENCE_MS
      let target = Math.min(
        Math.max(restart ? i : i + direction, 0),
        items.length - 1,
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
      go(target, !audio.paused || gapRef.current !== null)
    },
    [items, go],
  )

  const toggleSentenceLoop = useCallback(() => {
    setPendingA(null)
    const i = curRef.current
    if (loopRef.current?.kind === 'sentence') {
      setLoop(null)
    } else if (i !== null) {
      setLoop({ kind: 'sentence', first: i, last: i })
    }
  }, [setLoop])

  const markA = useCallback(() => {
    const i = curRef.current
    const l = loopRef.current
    if (i === null) {
      return
    }
    if (l?.kind === 'range') {
      setLoop({
        kind: 'range',
        first: Math.min(i, l.last),
        last: Math.max(i, l.last),
      })
    } else {
      setPendingA(i)
    }
  }, [setLoop])

  const markB = useCallback(() => {
    const i = curRef.current
    const l = loopRef.current
    if (i === null) {
      return
    }
    const a = l?.kind === 'range' ? l.first : (pendingA ?? i)
    setLoop({ kind: 'range', first: Math.min(a, i), last: Math.max(a, i) })
    setPendingA(null)
  }, [pendingA, setLoop])

  const exitRange = useCallback(() => {
    setPendingA(null)
    if (loopRef.current?.kind === 'range') {
      setLoop(null)
    }
  }, [setLoop])

  const toggleFavoriteNow = useCallback(() => {
    const i = curRef.current
    if (i !== null) {
      void onToggle(items[i].lesson, [items[i].sentence.id])
    }
  }, [items, onToggle])

  usePlayerKeys({
    togglePlay,
    prev: () => step(-1),
    next: () => step(1),
    toggleSentenceLoop,
    markA,
    markB,
    toggleFavorite: toggleFavoriteNow,
    exitRange,
  })

  // A selection covers list positions (data-sentence holds the index).
  const selection = useSentenceSelection(listRef)
  const selectionKept =
    selection?.ids.every((i) => kept.has(items[i].sentence)) ?? false
  const toggleSelection = (indexes: number[]) => {
    const byLesson = new Map<FavoriteLesson, number[]>()
    for (const i of indexes) {
      const { lesson, sentence } = items[i]
      byLesson.set(lesson, [...(byLesson.get(lesson) ?? []), sentence.id])
    }
    // All of them one way: out if every one is in, else in.
    for (const [lesson, ids] of byLesson) {
      const want = !selectionKept
      const todo = ids.filter(
        (id) => kept.has(lesson.sentences.find((s) => s.id === id)!) !== want,
      )
      if (todo.length > 0) {
        void onToggle(lesson, todo)
      }
    }
  }

  // Clicking a word plays from it; clicking elsewhere in a sentence plays the sentence.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (
      !document.getSelection()?.isCollapsed ||
      !(e.target instanceof Element)
    ) {
      return
    }
    if (e.target.closest('a, button')) {
      return
    }
    const row = e.target.closest<HTMLElement>('[data-row]')
    if (!row) {
      return
    }
    const word = e.target.closest<HTMLElement>('[data-start]')
    go(
      Number(row.dataset.row),
      true,
      word ? Number(word.dataset.start) : undefined,
    )
  }

  const onManualScroll = () => {
    manualScrollAt.current = Date.now()
  }

  const inRange = (i: number) =>
    loop?.kind === 'range' && i >= loop.first && i <= loop.last
  let index = 0

  return (
    <>
      <div
        ref={scrollRef}
        onWheel={onManualScroll}
        onTouchMove={onManualScroll}
        className="min-h-0 flex-1 [scrollbar-gutter:stable_both-edges] overflow-y-auto"
      >
        <article className="mx-auto max-w-[720px] px-6 pt-2 pb-10 md:px-10 md:pt-6">
          <div ref={listRef} onClick={onClick} className="relative">
            {groups.map((g) => (
              <section
                key={g.id}
                id={favoritesGroupId(g.id)}
                className="scroll-mt-2"
              >
                <h2 className="mt-8 mb-2 flex items-center gap-2.5 text-[13px] font-normal text-subtle">
                  <span className="font-mono text-[11px]">{g.number}</span>
                  <span className="italic">{g.title}</span>
                  <span className="h-px flex-1 bg-highlight-med" />
                </h2>
                {g.sentences.map((s) => {
                  const i = index++
                  const current = i === cur
                  const isKept = kept.has(s)
                  const looped =
                    inRange(i) ||
                    (loop?.kind === 'sentence' && loop.first === i)
                  return (
                    <div
                      key={s.id}
                      data-row={i}
                      className={cn(
                        'group relative -mx-3 flex cursor-pointer items-start gap-1.5 rounded-[10px] px-3 py-1.5',
                        !isKept && 'opacity-45',
                      )}
                    >
                      {/* Phones show it before the text; from md it sits in the margin, out of the
                          text's way, and appears on hover (always, once taken out, to put it back). */}
                      <button
                        type="button"
                        onClick={() => void onToggle(g, [s.id])}
                        aria-label={isKept ? '取消收藏' : '重新收藏'}
                        title={isKept ? '取消收藏' : '重新收藏'}
                        className={cn(
                          '-ml-1.5 grid h-[1.85em] w-7 shrink-0 place-items-center rounded-lg text-gold hover:bg-overlay',
                          'md:absolute md:top-1.5 md:-left-6 md:ml-0 md:transition-[opacity,scale,translate] md:duration-200 md:ease-out md:motion-reduce:transition-none',
                          isKept &&
                            'md:-translate-x-1 md:scale-75 md:opacity-0 md:group-hover:translate-x-0 md:group-hover:scale-100 md:group-hover:opacity-100 md:focus-visible:translate-x-0 md:focus-visible:scale-100 md:focus-visible:opacity-100',
                        )}
                      >
                        {isKept ? (
                          <StarFilled size={16} aria-hidden />
                        ) : (
                          <StarRegular size={16} aria-hidden />
                        )}
                      </button>
                      <div
                        lang="en"
                        className="prose max-w-none flex-1 prose-rosepine prose-p:my-0 prose-p:leading-[1.85]"
                      >
                        <p>
                          <SentenceText
                            sentence={s}
                            mark={i}
                            currentWord={current ? Math.max(word, 0) : -1}
                            dimmed={loop !== null && !looped}
                            favorite={false}
                            flagA={
                              loop?.kind === 'range' && loop.first === i
                                ? 'set'
                                : pendingA === i
                                  ? 'pending'
                                  : null
                            }
                            flagB={loop?.kind === 'range' && loop.last === i}
                          />
                        </p>
                      </div>
                    </div>
                  )
                })}
              </section>
            ))}

            {selection && (
              <SelectionPill menu={selection}>
                <SelectionButton
                  onClick={() => {
                    setPendingA(null)
                    setLoop({
                      kind: 'range',
                      first: selection.first,
                      last: selection.last,
                    })
                    go(selection.first, true)
                  }}
                >
                  <RepeatRegular size={14} aria-hidden />
                  循环播放
                </SelectionButton>
                <SelectionButton onClick={() => toggleSelection(selection.ids)}>
                  {selectionKept ? (
                    <StarFilled size={14} aria-hidden />
                  ) : (
                    <StarRegular size={14} aria-hidden />
                  )}
                  {selectionKept ? '取消收藏' : '收藏'}
                </SelectionButton>
              </SelectionPill>
            )}
          </div>
        </article>
      </div>

      <div className="relative shrink-0 bg-base px-4 py-2 md:bg-transparent md:px-10 md:py-3">
        {/* One segment per sentence along the top edge, as thick as the lesson page's bar. */}
        <div
          aria-hidden
          className="group/bar absolute inset-x-0 top-0 z-10 flex h-3 -translate-y-1/2 cursor-pointer items-center gap-px pointer-coarse:h-5"
        >
          {items.map((_, i) => (
            <span
              key={i}
              onClick={() => go(i, true)}
              className="flex h-full flex-1 items-center"
            >
              <span
                className={cn(
                  'w-full rounded-[1px] transition-[height,background-color]',
                  'h-[3px] group-hover/bar:h-[5px]',
                  cur !== null && i <= cur
                    ? i < cur
                      ? 'bg-accent/60'
                      : 'bg-accent'
                    : 'bg-highlight-med',
                )}
              />
            </span>
          ))}
        </div>
        {/* The A-B run as a see-through band over its segments, bracketed at both ends, the
            same as the lesson page's. */}
        {loop?.kind === 'range' && (
          <div
            aria-hidden
            style={{
              left: `${(loop.first / items.length) * 100}%`,
              right: `${((items.length - 1 - loop.last) / items.length) * 100}%`,
            }}
            className="pointer-events-none absolute top-0 z-20 h-2.5 -translate-y-1/2 rounded-[2px] border-x-2 border-accent bg-accent/25"
          />
        )}
        <PlayerControls
          playing={playing}
          loop={loop?.kind ?? null}
          abHint="选中几句，或按 A、B 设置起点和终点"
          onTogglePlay={togglePlay}
          onPrevSentence={() => step(-1)}
          onNextSentence={() => step(1)}
          onToggleLoop={toggleSentenceLoop}
          onExitRange={exitRange}
          status={
            <>
              <span className="text-text">{cur === null ? '–' : cur + 1}</span>{' '}
              / {items.length}
            </>
          }
        />
      </div>
      <audio ref={audioRef} preload="none" />
    </>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-subtle">
      <div>{children}</div>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[720px] space-y-4 px-6 pt-8 md:px-10 md:pt-14"
      aria-hidden
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="h-5 animate-pulse rounded bg-overlay"
          style={{ width: `${90 - i * 12}%` }}
        />
      ))}
    </div>
  )
}
