'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { ArrowRightUpRegular } from '@mingcute/react/core-regular/arrow-right-up'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import type { Route } from 'next'
import Link from 'next/link'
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
import { favoritesGroupId } from '@/components/lesson-nav'
import { useNav } from '@/components/nav'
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
import { indexAt } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

/** Start a little before a sentence so its onset is not clipped (as the lesson page does). */
const PREROLL_MS = 150
/** "Previous" restarts the current sentence if it has played this long. */
const RESTART_SENTENCE_MS = 1000
/** After the reader scrolls by hand, stop following the audio for this long. */
const MANUAL_SCROLL_HOLD_MS = 4000
/** The next favorite starts within this of where the last one ended: play on instead of seeking. */
const CONTINUOUS_MS = 400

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
  const { status, unlock, saved, favorites, change } = useFavoritesContext()
  const nav = useNav()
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
      <Notice>
        这台设备还没有输入收藏口令。
        <button
          type="button"
          onClick={() => void unlock()}
          className="mt-4 block rounded-lg bg-accent px-4 py-2 text-sm font-bold text-surface dark:text-base"
        >
          输入口令
        </button>
      </Notice>
    )
  }
  if (failed) {
    return <Notice>收藏没有加载出来，请刷新再试。</Notice>
  }
  if (!groups) {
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
      focus={nav.lesson}
      onFocus={nav.setLesson}
    />
  )
}

type PlayerProps = {
  groups: FavoriteLesson[]
  items: Item[]
  /** The sentences still favorited. */
  kept: Set<Sentence>
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
  /** The lesson the sidebar has in focus; the list starts there. */
  focus: string | null
  onFocus: (lesson: string) => void
}

function Player({
  groups,
  items,
  kept,
  onToggle,
  focus,
  onFocus,
}: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const manualScrollAt = useRef(0)
  const playing = usePlaying(audioRef)

  // Refs for the frame loop; state mirrors them for rendering.
  const curRef = useRef<number | null>(null)
  const [cur, setCurState] = useState<number | null>(null)
  const loopRef = useRef<Loop | null>(null)
  const [loop, setLoopState] = useState<Loop | null>(null)
  const [pendingA, setPendingA] = useState<number | null>(null)
  const [word, setWord] = useState(-1)
  // The lesson file the audio has loaded, and where the last seek was aimed (see the lesson page).
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)

  const setCur = useCallback(
    (i: number | null) => {
      curRef.current = i
      setCurState(i)
      if (i !== null) {
        onFocus(items[i].lesson.id)
      }
    },
    [items, onFocus],
  )
  const setLoop = useCallback((next: Loop | null) => {
    loopRef.current = next
    setLoopState(next)
  }, [])

  // Next keeps a page it leaves mounted, hidden (for going back): stop the sound when it does.
  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [])

  // Open at the lesson in focus.
  const focusAtStart = useRef(focus)
  useEffect(() => {
    const id = focusAtStart.current
    if (id) {
      document.getElementById(favoritesGroupId(id))?.scrollIntoView()
    }
  }, [])

  /** Go to item `i`, at `ms` (a word) or its start, a little early; play if asked. */
  const go = useCallback(
    (i: number, play: boolean, ms?: number) => {
      const audio = audioRef.current
      const item = items[i]
      if (!audio || !item) {
        return
      }
      const target = ms ?? item.start
      const at = Math.max(0, target - PREROLL_MS) / 1000
      targetRef.current = target
      setCur(i)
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
    [items, setCur, setLoop],
  )

  /** At the end of item `i`: repeat, move on, or stop after the last one. */
  const finished = useCallback(
    (i: number, ms: number) => {
      const audio = audioRef.current!
      const l = loopRef.current
      if (l?.kind === 'sentence') {
        go(i, true)
      } else if (l?.kind === 'range' && i >= l.last) {
        go(l.first, true)
      } else if (i + 1 < items.length) {
        const next = items[i + 1]
        // The next favorite follows straight on in the same file: just keep playing.
        if (
          next.lesson.audio === srcRef.current &&
          next.start >= ms - 50 &&
          next.start - ms < CONTINUOUS_MS
        ) {
          targetRef.current = null
          setCur(i + 1)
        } else {
          go(i + 1, true)
        }
      } else {
        // The end of the list: stop, and stop the download too.
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
        srcRef.current = null
        setCur(null)
        setWord(-1)
      }
    },
    [items, go, setCur],
  )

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
          finished(i, ms)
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
    if (i === null || !srcRef.current) {
      // Nothing loaded: start at the lesson in focus, else the top.
      const first = items.findIndex((it) => it.lesson.id === focus)
      go(i ?? Math.max(first, 0), true)
    } else if (audio.paused) {
      void audio.play()
    } else {
      audio.pause()
    }
  }, [items, focus, go])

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
      go(target, !audio.paused)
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
                  return (
                    <div
                      key={s.id}
                      data-row={i}
                      className={cn(
                        'group -mx-3 flex cursor-pointer items-start gap-2 rounded-[10px] px-3 py-1.5',
                        !isKept && 'opacity-45',
                      )}
                    >
                      <div
                        lang="en"
                        className="prose max-w-none flex-1 prose-rosepine prose-p:my-0 prose-p:leading-[1.85]"
                      >
                        <p>
                          <SentenceText
                            sentence={s}
                            mark={i}
                            currentWord={current ? Math.max(word, 0) : -1}
                            looped={
                              inRange(i) ||
                              (loop?.kind === 'sentence' && loop.first === i)
                            }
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
                      <span className="flex h-[1.85em] shrink-0 items-center gap-0.5 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={() => void onToggle(g, [s.id])}
                          aria-label={isKept ? '取消收藏' : '重新收藏'}
                          title={isKept ? '取消收藏' : '重新收藏'}
                          className="grid size-7 place-items-center rounded-lg text-gold hover:bg-overlay"
                        >
                          {isKept ? (
                            <StarFilled size={16} aria-hidden />
                          ) : (
                            <StarRegular size={16} aria-hidden />
                          )}
                        </button>
                        <Link
                          href={`/lessons/${g.id}` as Route}
                          aria-label="在课文中打开"
                          title="在课文中打开"
                          className="grid size-7 place-items-center rounded-lg text-subtle hover:bg-overlay hover:text-text"
                        >
                          <ArrowRightUpRegular size={16} aria-hidden />
                        </Link>
                      </span>
                    </div>
                  )
                })}
              </section>
            ))}
            <p className="mt-12 text-center text-xs text-subtle">— 到底了 —</p>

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
                  循环这几句
                </SelectionButton>
                <SelectionButton onClick={() => toggleSelection(selection.ids)}>
                  <StarRegular size={14} aria-hidden />
                  {selectionKept ? '取消收藏' : '收藏'}
                </SelectionButton>
              </SelectionPill>
            )}
          </div>
        </article>
      </div>

      <div className="relative shrink-0 bg-base px-4 py-2 md:bg-transparent md:px-10 md:py-3">
        {/* One segment per sentence along the top edge; the A-B run stands taller. */}
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 z-10 flex h-3 -translate-y-1/2 cursor-pointer items-center gap-px"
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
                  inRange(i) ? 'h-2' : 'h-1',
                  cur !== null && i <= cur
                    ? i < cur
                      ? 'bg-accent/60'
                      : 'bg-accent'
                    : inRange(i)
                      ? 'bg-accent/35'
                      : 'bg-highlight-med',
                )}
              />
            </span>
          ))}
        </div>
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
