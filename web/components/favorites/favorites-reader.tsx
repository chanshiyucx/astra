'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { StarRegular } from '@mingcute/react/core-regular/star'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import {
  callFavorites,
  useFavoritesContext,
} from '@/components/favorites-provider'
import { TokenUnlock } from '@/components/favorites/token-unlock'
import { SegmentedPlayerBar, usePlaying } from '@/components/reader/player-bar'
import {
  SelectionActions,
  SentenceText,
  useSentenceSelection,
} from '@/components/reader/transcript'
import {
  useAudioClock,
  useAutoScroll,
  useLoop,
  usePlayerKeys,
} from '@/components/reader/use-player'
import type { Sentence } from '@/lib/content'
import { placeFavorites, type FavoriteLesson } from '@/lib/favorites'
import {
  GAP_MS,
  loopMarks,
  nextAfter,
  prerollStart,
  resolvePreroll,
  stepSentence,
} from '@/lib/playback'
import {
  useProgress,
  useProgressLoaded,
  type FavoritesJump,
  type FavoriteSpot,
} from '@/lib/progress'
import { indexAt } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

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

/** The id at the start of a lesson's group, which the sidebar scrolls to. */
const groupId = (lesson: string) => `favorites-${lesson}`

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
  const { status, tryToken, saved, favorites, toggle } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [groups, setGroups] = useState<FavoriteLesson[] | null>(null)
  const [failed, setFailed] = useState(false)

  // Fetched after any change still being saved, so the list includes it. Again each time the
  // page is shown: Next keeps it mounted while another page is open, and favorites may change there.
  const whenSaved = useEffectEvent(() => saved())
  useEffect(() => {
    if (status !== 'ready') {
      return
    }
    let live = true
    whenSaved()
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
  }, [status])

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
  const items = groups.flatMap((g) => g.sentences.map((s) => toItem(g, s)))
  if (items.length === 0) {
    return (
      <Notice>
        还没有收藏的句子。在课文里选中句子点「收藏」，或在播放时按 F。
      </Notice>
    )
  }

  // A sentence taken out stays in the list, dimmed, until the page is reloaded: it can be put back.
  const kept = new Set<Sentence>()
  for (const g of groups) {
    const placed = placeFavorites(favorites.lessons[g.id] ?? [], g.sentences)
    g.sentences.forEach((s) => placed.has(s.id) && kept.add(s))
  }

  return (
    // A different list starts a fresh player: positions and loops are indexes into it.
    <Player
      key={signature(groups)}
      groups={groups}
      items={items}
      kept={kept}
      onToggle={(lesson, ids) => toggle(lesson.id, lesson.sentences, ids)}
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
  // In the pause between two sentences: the audio is stopped, but playback is still on.
  const gapRef = useRef<number | null>(null)
  const [resting, setResting] = useState(false)
  const playing = usePlaying(audioRef) || resting
  const cancelGap = () => {
    if (gapRef.current !== null) {
      window.clearTimeout(gapRef.current)
      gapRef.current = null
      setResting(false)
    }
  }
  useEffect(() => cancelGap, [])

  // A ref for the audio clock; state mirrors it for rendering. The cursor starts where the
  // saved progress puts it, paused and with nothing loaded yet.
  const [startAt] = useState(() => startingPlace(items, useProgress.getState()))
  const curRef = useRef<number | null>(startAt)
  const [cur, setCurState] = useState<number | null>(startAt)
  const [word, setWord] = useState(-1)
  const loop = useLoop(items.length)
  // The lesson file the audio has loaded, where the last seek was aimed (see the lesson page),
  // and a position waiting for a new file's metadata, which a newer move cancels.
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)
  const pendingSeek = useRef<AbortController | null>(null)

  /** Move the cursor and keep the place; `focus` also makes its lesson the one in focus. */
  const setCur = (i: number | null, focus = true) => {
    curRef.current = i
    setCurState(i)
    const { saveFavorite, setLesson } = useProgress.getState()
    saveFavorite(i === null ? null : spotOf(items[i]))
    if (i !== null && focus) {
      setLesson(items[i].lesson.id)
    }
  }

  const { onManualScroll, resetManualScroll } = useAutoScroll(
    scrollRef,
    cur === null ? null : `${cur}:${word}`,
    (container) =>
      container.querySelector<HTMLElement>('[data-current]') ??
      container.querySelector<HTMLElement>(`[data-sentence="${cur}"]`),
  )

  /**
   * Go to item `i`, at `ms` (a word) or its start, a little early; play if asked. `quiet`
   * leaves the lesson in focus alone (moves the page makes on its own, not the reader's).
   */
  const go = (i: number, play: boolean, ms?: number, quiet = false) => {
    const audio = audioRef.current
    const item = items[i]
    if (!audio || !item) {
      return
    }
    cancelGap()
    pendingSeek.current?.abort()
    const target = ms ?? item.start
    const at = prerollStart(target) / 1000
    targetRef.current = target
    setCur(i, !quiet)
    // Shown at once: a file still loading does not tick the clock.
    const k = indexAt(item.starts, target)
    setWord(k < 0 ? -1 : item.words[k])
    resetManualScroll()
    if (srcRef.current !== item.lesson.audio) {
      // Another lesson: load its file from this point (media fragment), not from the start.
      srcRef.current = item.lesson.audio
      audio.src = `${item.lesson.audio}#t=${at}`
      const ac = new AbortController()
      pendingSeek.current = ac
      audio.addEventListener(
        'loadedmetadata',
        () => {
          audio.currentTime = at
        },
        { once: true, signal: ac.signal },
      )
    } else {
      audio.currentTime = at
    }
    if (play) {
      void audio.play()
    }
    loop.follow(i)
  }

  /** At the end of item `i`: repeat, move on, or stop after the last one. */
  const finished = (audio: HTMLAudioElement, i: number) => {
    const next = nextAfter(i, loop.getLoop())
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
  }

  // The word playing now, and the end of the sentence.
  useAudioClock(audioRef, (audio) => {
    const i = curRef.current
    const item = i === null ? undefined : items[i]
    if (i === null || !item || audio.readyState < 1) {
      return
    }
    const ms = audio.currentTime * 1000
    // Unbounded: a new file plays from 0 until it can take the position.
    const { time, inPreroll } = resolvePreroll(ms, targetRef.current, false)
    if (!inPreroll) {
      targetRef.current = null
    }
    if (!audio.paused && !audio.seeking && !inPreroll && ms >= item.end) {
      finished(audio, i)
    } else {
      const k = indexAt(item.starts, time)
      setWord(k < 0 ? -1 : item.words[k])
    }
  })

  /** Bring item `i` into view: its lesson's heading if it is the first there, else the row. */
  const reveal = (i: number, smooth: boolean) => {
    const behavior = smooth ? 'smooth' : 'instant'
    if (i === 0 || items[i - 1].lesson !== items[i].lesson) {
      document
        .getElementById(groupId(items[i].lesson.id))
        ?.scrollIntoView({ block: 'start', behavior })
    } else {
      listRef.current
        ?.querySelector(`[data-row="${i}"]`)
        ?.scrollIntoView({ block: 'center', behavior })
    }
  }

  // Open at the starting place, and keep it as the place from now on. Once: the effect runs
  // again each time Next shows the page, and by then the reader may have moved on.
  const opened = useRef(false)
  const open = useEffectEvent(() => {
    if (startAt !== null) {
      reveal(startAt, false)
      useProgress.getState().saveFavorite(spotOf(items[startAt]))
    }
  })
  useEffect(() => {
    if (!opened.current) {
      opened.current = true
      open()
    }
  }, [])

  // Requests to go to a lesson (lib/progress.ts), including one made while the page was hidden.
  const handledJump = useRef(useProgress.getState().jump?.n ?? 0)
  const handleJump = useEffectEvent((jump: FavoritesJump | null) => {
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
  })
  useEffect(() => {
    queueMicrotask(() => handleJump(useProgress.getState().jump))
    return useProgress.subscribe((state) => handleJump(state.jump))
  }, [])

  const togglePlay = () => {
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
        const next = nextAfter(i, loop.getLoop())
        go(next < items.length ? next : i, true)
      } else {
        void audio.play()
      }
    } else {
      audio.pause()
    }
  }

  const step = (direction: -1 | 1) => {
    const audio = audioRef.current
    const i = curRef.current
    if (!audio || i === null) {
      go(0, false)
      return
    }
    const target = stepSentence(
      i,
      audio.currentTime * 1000 - items[i].start,
      direction,
      items.length,
      loop.getLoop(),
    )
    go(target, !audio.paused || gapRef.current !== null)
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

  // A selection covers list positions (data-sentence holds the index).
  const selection = useSentenceSelection(listRef)
  const selectionKept =
    selection?.ids.every((i) => kept.has(items[i].sentence)) ?? false
  // All of them one way: out if every one is in, else in.
  const toggleSelection = (indexes: number[]) => {
    const todo = indexes
      .map((i) => items[i])
      .filter((it) => kept.has(it.sentence) === selectionKept)
    for (const [lesson, list] of Map.groupBy(todo, (it) => it.lesson)) {
      void onToggle(
        lesson,
        list.map((it) => it.sentence.id),
      )
    }
  }

  // Clicking a word plays from it; clicking elsewhere in a sentence plays the sentence.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (
      !document.getSelection()?.isCollapsed ||
      !(e.target instanceof Element) ||
      e.target.closest('a, button')
    ) {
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

  const { loop: activeLoop } = loop.state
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
              <section key={g.id} id={groupId(g.id)} className="scroll-mt-2">
                <h2 className="mt-8 mb-2 flex items-center gap-2.5 text-[13px] font-normal text-subtle">
                  <span className="font-mono text-[11px]">{g.number}</span>
                  <span className="italic">{g.title}</span>
                  <span className="h-px flex-1 bg-highlight-med" />
                </h2>
                {g.sentences.map((s) => {
                  const i = index++
                  const isKept = kept.has(s)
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
                            // Before its first word plays (in the preroll), mark that word.
                            currentWord={
                              i === cur
                                ? Math.max(word, items[i].words[0] ?? 0)
                                : -1
                            }
                            favorite={false}
                            {...loopMarks(loop.state, i)}
                          />
                        </p>
                      </div>
                    </div>
                  )
                })}
              </section>
            ))}

            {selection && (
              <SelectionActions
                menu={selection}
                allFavorited={selectionKept}
                onLoop={() => {
                  loop.setRange(selection.first, selection.last)
                  go(selection.first, true)
                }}
                onFavorite={() => toggleSelection(selection.ids)}
              />
            )}
          </div>
        </article>
      </div>

      <SegmentedPlayerBar
        playing={playing}
        total={items.length}
        current={cur}
        loop={activeLoop?.kind ?? null}
        range={activeLoop?.kind === 'range' ? activeLoop : null}
        onPick={(i) => go(i, true)}
        onTogglePlay={togglePlay}
        onPrevSentence={() => step(-1)}
        onNextSentence={() => step(1)}
        onToggleLoop={() => loop.toggleSentence(curRef.current)}
        onExitRange={loop.exitRange}
      />
      <audio ref={audioRef} preload="none" />
    </>
  )
}

function Notice({ children }: { children: ReactNode }) {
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
