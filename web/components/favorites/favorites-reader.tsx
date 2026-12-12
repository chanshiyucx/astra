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
  type RefObject,
} from 'react'
import { useFavoritesContext } from '@/components/favorites-provider'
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
import { callFavorites } from '@/lib/favorites-client'
import {
  GAP_MS,
  loopMarks,
  nextAfter,
  prerollStart,
  resolvePreroll,
  stepSentence,
  type LoopState,
} from '@/lib/playback'
import {
  progressStore,
  useProgressLoaded,
  type FavoritesJump,
  type FavoriteSpot,
} from '@/lib/progress'
import { indexAt } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

type Item = {
  lesson: FavoriteLesson
  sentence: Sentence
  start: number
  end: number
  starts: number[]
  words: number[]
}

const groupId = (lesson: string) => `favorites-${lesson}`

function spotOf(item: Item): FavoriteSpot {
  return {
    lesson: item.lesson.id,
    sentence: item.sentence.id,
    text: item.sentence.text,
  }
}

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

type Section = { lesson: FavoriteLesson; start: number }

function buildList(groups: FavoriteLesson[]) {
  const items: Item[] = []
  const sections: Section[] = groups.map((lesson) => {
    const start = items.length
    for (const sentence of lesson.sentences) {
      items.push(toItem(lesson, sentence))
    }
    return { lesson, start }
  })
  return { items, sections }
}

export function FavoritesReader() {
  const { status, tryToken, saved, favorites, toggle } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [groups, setGroups] = useState<FavoriteLesson[] | null>(null)
  const [failed, setFailed] = useState(false)

  // Refetch when the route becomes visible again.
  const whenSaved = useEffectEvent(() => saved())
  useEffect(() => {
    if (status !== 'ready') {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    whenSaved()
      .then(() => callFavorites('/sentences', { signal }))
      .then(
        (body) => {
          if (!signal.aborted) {
            const next = body as FavoriteLesson[]
            const snapshot = JSON.stringify(next)
            setGroups((prev) =>
              JSON.stringify(prev) === snapshot ? prev : next,
            )
            setFailed(false)
          }
        },
        (e: unknown) => {
          if (!signal.aborted) {
            console.error(e)
            setFailed(true)
          }
        },
      )
    return () => controller.abort()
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
  if (status === 'error' || (failed && !groups)) {
    return <Notice>收藏没有加载出来，请刷新再试。</Notice>
  }
  if (!groups || !loaded) {
    return <ListSkeleton />
  }
  const { items, sections } = buildList(groups)
  if (items.length === 0) {
    return (
      <Notice>
        还没有收藏的句子。在课文里选中句子点「收藏」，或在播放时按 F。
      </Notice>
    )
  }

  // Keep removed rows available for undo.
  const kept = new Set<Sentence>()
  for (const g of groups) {
    const placed = placeFavorites(favorites.lessons[g.id] ?? [], g.sentences)
    g.sentences.forEach((s) => placed.has(s.id) && kept.add(s))
  }

  return (
    <Player
      key={signature(groups)}
      sections={sections}
      items={items}
      kept={kept}
      onToggle={(lesson, ids) => toggle(lesson.id, lesson.sentences, ids)}
    />
  )
}

type PlayerProps = {
  sections: Section[]
  items: Item[]
  kept: Set<Sentence>
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
}

function Player({ sections, items, kept, onToggle }: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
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

  const [{ startAt, jumpN }] = useState(() => {
    const state = progressStore.getState()
    return {
      startAt: startingPlace(items, state),
      jumpN: state.jump?.n ?? 0,
    }
  })
  const curRef = useRef<number | null>(startAt)
  const [cur, setCurState] = useState<number | null>(startAt)
  const [word, setWord] = useState(-1)
  const loop = useLoop(items.length)
  const srcRef = useRef<string | null>(null)
  const targetRef = useRef<number | null>(null)
  const pendingSeek = useRef<AbortController | null>(null)

  const setCur = (i: number | null, focus = true) => {
    curRef.current = i
    setCurState(i)
    const { saveFavorite, setLesson } = progressStore.getState()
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
    const k = indexAt(item.starts, target)
    setWord(k < 0 ? -1 : item.words[k])
    resetManualScroll()
    if (srcRef.current !== item.lesson.audio) {
      // Start buffering near the seek target.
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
      audio.removeAttribute('src')
      audio.load()
      srcRef.current = null
      setCur(null)
      setWord(-1)
    }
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
      gapRef.current === null &&
      (ended ||
        (!audio.paused && !audio.seeking && !inPreroll && ms >= item.end))
    ) {
      finished(audio, i)
    } else {
      const k = indexAt(item.starts, time)
      setWord(k < 0 ? -1 : item.words[k])
    }
  })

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

  // Next.js reruns effects when revealing a route.
  const opened = useRef(false)
  const open = useEffectEvent(() => {
    if (startAt !== null) {
      reveal(startAt, false)
      progressStore.getState().saveFavorite(spotOf(items[startAt]))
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
    const i = curRef.current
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
    queueMicrotask(() => handleJump(progressStore.getState().jump))
    return progressStore.subscribe((state) => handleJump(state.jump))
  }, [])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const i = curRef.current
    if (gapRef.current !== null) {
      cancelGap()
    } else if (i === null || srcRef.current !== items[i].lesson.audio) {
      go(i ?? 0, true)
    } else if (audio.paused) {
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

  const { loop: activeLoop } = loop.state

  return (
    <>
      <div
        ref={scrollRef}
        onWheel={onManualScroll}
        onTouchMove={onManualScroll}
        className="min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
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
            onPick={(i, ms) => go(i, true, ms)}
            onToggle={onToggle}
            onLoopSelection={(first, last) => {
              loop.setRange(first, last)
              go(first, true)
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

function FavoritesList({
  listRef,
  sections,
  items,
  kept,
  cur,
  word,
  loopState,
  onPick,
  onToggle,
  onLoopSelection,
}: {
  listRef: RefObject<HTMLDivElement | null>
  sections: Section[]
  items: Item[]
  kept: Set<Sentence>
  cur: number | null
  word: number
  loopState: LoopState
  onPick: (index: number, ms?: number) => void
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
  onLoopSelection: (first: number, last: number) => void
}) {
  const selection = useSentenceSelection(listRef)
  const selectionKept =
    selection?.ids.every((i) => kept.has(items[i].sentence)) ?? false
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
    const wordEl = e.target.closest<HTMLElement>('[data-start]')
    onPick(
      Number(row.dataset.row),
      wordEl ? Number(wordEl.dataset.start) : undefined,
    )
  }

  return (
    <div ref={listRef} onClick={onClick} className="relative">
      {sections.map(({ lesson: g, start }) => (
        <section key={g.id} id={groupId(g.id)} className="scroll-mt-2">
          <h2 className="mt-8 mb-2 flex items-center gap-2.5 text-[13px] font-normal text-subtle">
            <span className="font-mono text-[11px]">{g.number}</span>
            <span className="italic">{g.title}</span>
            <span className="h-px flex-1 bg-highlight-med" />
          </h2>
          {g.sentences.map((s, offset) => {
            const i = start + offset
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
                      currentWord={
                        i === cur ? Math.max(word, items[i].words[0] ?? 0) : -1
                      }
                      favorite={false}
                      {...loopMarks(loopState, i)}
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
          onLoop={() => onLoopSelection(selection.first, selection.last)}
          onFavorite={() => toggleSelection(selection.ids)}
        />
      )}
    </div>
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
      className="mx-auto w-full max-w-180 space-y-4 px-6 pt-8 md:px-10 md:pt-14"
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
