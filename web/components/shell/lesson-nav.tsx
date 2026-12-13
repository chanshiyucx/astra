'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { useNav } from '@/components/shell/nav'
import { cn } from '@/lib/cn'
import { useProgress, useProgressLoaded } from '@/lib/progress/local'
import { formatTime } from '@/lib/timeline'

export type LessonItem = {
  id: string
  number: string | null
  title: string
  duration: number
}

const FAVORITES_PATH = '/favorites'
const STATS_PATH = '/stats'

function parseOpenedLesson(pathname: string): string | null {
  const match = /^\/lessons\/([^/]+)$/.exec(pathname)
  if (!match) {
    return null
  }
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

export function LessonNav({ lessons }: { lessons: LessonItem[] }) {
  const pathname = usePathname()
  const { open, setOpen, playingLesson } = useNav()
  const list = useRef<HTMLElement>(null)
  const loaded = useProgressLoaded()
  const focus = useProgress((s) => s.lesson?.id ?? null)
  const favoritesAt = useProgress((s) => s.displayedFavorite)
  const setLesson = useProgress((s) => s.setLesson)
  const jumpFavorites = useProgress((s) => s.jumpFavorites)
  const { favorites, groups, playable, status } = useFavoritesContext()
  const onFavorites = pathname === FAVORITES_PATH
  // The stats page sits outside both tabs.
  const onStats = pathname === STATS_PATH
  const opened = parseOpenedLesson(pathname)

  useEffect(() => {
    if (loaded && opened) {
      setLesson(opened)
    }
  }, [loaded, opened, setLesson])

  useEffect(() => {
    const current = list.current?.querySelector('[aria-current]')
    current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [opened, onFavorites, favoritesAt, status, open])

  const countsReady = status === 'ready'
  const totalFavorites = Object.values(favorites.lessons).reduce(
    (n, list) => n + list.length,
    0,
  )
  const validFocus =
    focus && lessons.some((lesson) => lesson.id === focus) ? focus : null
  const lessonsHref = (validFocus ? `/lessons/${validFocus}` : '/') as Route

  const finishSelection = (event: MouseEvent<HTMLElement>) => {
    // Release pointer focus for player shortcuts, but keep the keyboard's Tab position.
    if (event.detail > 0) event.currentTarget.blur()
    setOpen(false)
  }

  return (
    <>
      <div className="relative grid shrink-0 grid-cols-2 gap-0.5 rounded-xl bg-overlay p-1">
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 col-start-1 col-end-2 row-start-1 row-end-2 rounded-lg bg-surface shadow-xs motion-safe:transition-[transform,opacity] motion-safe:duration-250 motion-safe:ease-snappy',
            onFavorites && 'translate-x-[calc(100%+(--spacing(0.5)))]',
            onStats && 'opacity-0',
          )}
        />
        <Tab
          href={lessonsHref}
          active={!onFavorites && !onStats}
          count={lessons.length}
        >
          Lessons
        </Tab>
        <Tab
          href={FAVORITES_PATH}
          active={onFavorites}
          count={countsReady ? totalFavorites : null}
        >
          Favorites
        </Tab>
      </div>

      <nav
        ref={list}
        aria-label="Lessons"
        className="scroll-fade -mx-3 -mt-2 flex min-h-0 flex-1 scroll-py-4 flex-col overflow-y-auto overscroll-contain px-3 pb-1"
      >
        {lessons.length === 0 ? (
          <p className="px-2 py-1 text-sm text-subtle">No lessons yet</p>
        ) : (
          <ul className="space-y-0.5">
            {onFavorites
              ? lessons.map((lesson) => {
                  // Stored favorites stand in until the playable groups load.
                  const count = groups
                    ? (playable.get(lesson.id) ?? 0)
                    : (favorites.lessons[lesson.id]?.length ?? 0)
                  const active = countsReady && lesson.id === favoritesAt
                  return (
                    <li key={lesson.id}>
                      <button
                        type="button"
                        disabled={!countsReady || !groups || count === 0}
                        aria-current={active ? 'location' : undefined}
                        onClick={(event) => {
                          setLesson(lesson.id)
                          jumpFavorites(lesson.id)
                          finishSelection(event)
                        }}
                        className={cn(
                          rowClass(active),
                          'disabled:pointer-events-none disabled:opacity-45',
                        )}
                      >
                        <LessonRow
                          lesson={lesson}
                          active={active}
                          playing={active && playingLesson === lesson.id}
                          side={countsReady ? count || '–' : ''}
                        />
                      </button>
                    </li>
                  )
                })
              : lessons.map((lesson) => {
                  const active = opened === lesson.id
                  return (
                    <li key={lesson.id}>
                      <Link
                        href={`/lessons/${lesson.id}` as Route}
                        onClick={finishSelection}
                        aria-current={active ? 'page' : undefined}
                        className={rowClass(active)}
                      >
                        <LessonRow
                          lesson={lesson}
                          active={active}
                          playing={active && playingLesson === lesson.id}
                          showProgress
                          side={formatTime(lesson.duration / 1000)}
                        />
                      </Link>
                    </li>
                  )
                })}
          </ul>
        )}
      </nav>
    </>
  )
}

function rowClass(active: boolean) {
  return cn(
    'group/lesson relative flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors focus-visible:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-hidden focus-visible:ring-inset',
    active
      ? 'bg-surface before:absolute before:left-0 before:h-4 before:w-0.75 before:rounded-full before:bg-accent'
      : 'hover:bg-overlay',
  )
}

function LessonRow({
  lesson,
  active,
  side,
  playing,
  showProgress = false,
}: {
  lesson: LessonItem
  active: boolean
  side: ReactNode
  playing: boolean
  showProgress?: boolean
}) {
  const ms = useProgress((s) => s.lessons[lesson.id]?.ms ?? 0)
  const hasProgress = showProgress && ms > 0 && lesson.duration > 0
  const position = formatTime(ms / 1000)
  return (
    <>
      <span
        className={cn(
          'w-[4ch] shrink-0 font-mono text-2xs',
          active ? 'text-accent' : 'text-subtle',
        )}
      >
        {playing ? (
          <span className="flex h-4 items-center justify-center gap-0.5">
            <span className="sr-only">{lesson.number}, playing</span>
            {[7, 13, 9, 5].map((height, i) => (
              <span
                key={height}
                className="wave-bar w-0.5 rounded-full bg-current"
                style={{ height, animationDelay: `${-i * 0.23}s` }}
              />
            ))}
          </span>
        ) : (
          lesson.number
        )}
      </span>
      <span
        title={
          hasProgress
            ? `${lesson.title} · at ${position} of ${side}`
            : lesson.title
        }
        className={cn(
          'min-w-0 flex-1 truncate text-sm decoration-accent underline-offset-4 group-focus-visible/lesson:underline',
          active && 'text-accent',
        )}
      >
        {lesson.title}
      </span>
      <span className="w-[5ch] shrink-0 text-right font-mono text-2xs text-subtle">
        {side}
      </span>
      {active && hasProgress && (
        <span
          aria-hidden
          className="absolute inset-x-2.5 bottom-0 h-0.5 overflow-hidden rounded-full bg-accent/8"
        >
          <span
            className="block h-full origin-left rounded-full bg-accent/45 transition-[scale,background-color] duration-300 group-hover/lesson:bg-accent"
            style={{ scale: `${Math.min(1, ms / lesson.duration)} 1` }}
          />
        </span>
      )}
    </>
  )
}

function Tab({
  href,
  active,
  count,
  children,
}: {
  href: Route
  active: boolean
  count: number | null
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs transition-colors',
        active ? 'font-bold' : 'text-subtle hover:text-text',
      )}
    >
      {children}
      {count !== null && (
        <span className="font-mono text-2xs font-normal text-subtle">
          {count}
        </span>
      )}
    </Link>
  )
}
