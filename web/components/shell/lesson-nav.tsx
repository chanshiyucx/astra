'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { useNav } from '@/components/shell/nav'
import { cn } from '@/lib/cn'
import { useProgress } from '@/lib/progress'
import { formatTime } from '@/lib/timeline'

export type LessonItem = {
  id: string
  number: string | null
  title: string
  duration: number
}

const FAVORITES_PATH = '/favorites'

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
  const { setOpen } = useNav()
  const focus = useProgress((s) => s.lesson)
  const favoritesAt = useProgress((s) => s.favorites?.lesson ?? null)
  const setLesson = useProgress((s) => s.setLesson)
  const jumpFavorites = useProgress((s) => s.jumpFavorites)
  const { favorites, status } = useFavoritesContext()
  const onFavorites = pathname === FAVORITES_PATH
  const opened = parseOpenedLesson(pathname)

  useEffect(() => {
    if (opened) {
      setLesson(opened)
    }
  }, [opened, setLesson])

  const countsReady = status === 'ready'
  const totalFavorites = Object.values(favorites.lessons).reduce(
    (n, list) => n + list.length,
    0,
  )
  const lessonsHref = (focus ? `/lessons/${focus}` : '/') as Route

  return (
    <>
      <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-[11px] bg-overlay p-0.75">
        <Tab href={lessonsHref} active={!onFavorites} count={lessons.length}>
          全部课程
        </Tab>
        <Tab
          href={FAVORITES_PATH}
          active={onFavorites}
          count={countsReady ? totalFavorites : null}
          onClick={() => !onFavorites && focus && jumpFavorites(focus, 'keep')}
        >
          我的收藏
        </Tab>
      </div>

      <nav
        aria-label="课程列表"
        className="-mx-3 -mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-1"
      >
        {lessons.length === 0 ? (
          <p className="px-2 py-1 text-[13px] text-subtle">还没有课程</p>
        ) : (
          <ul className="space-y-0.5">
            {onFavorites
              ? lessons.map((lesson) => {
                  const count = favorites.lessons[lesson.id]?.length ?? 0
                  const active = countsReady && lesson.id === favoritesAt
                  return (
                    <li key={lesson.id}>
                      <button
                        type="button"
                        disabled={!countsReady || count === 0}
                        aria-current={active ? 'location' : undefined}
                        onClick={() => {
                          setLesson(lesson.id)
                          jumpFavorites(lesson.id, 'first')
                          setOpen(false)
                        }}
                        className={cn(
                          rowClass(active),
                          'disabled:pointer-events-none disabled:opacity-45',
                        )}
                      >
                        <LessonRow
                          lesson={lesson}
                          active={active}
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
                        onClick={() => setOpen(false)}
                        aria-current={active ? 'page' : undefined}
                        className={rowClass(active)}
                      >
                        <LessonRow
                          lesson={lesson}
                          active={active}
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
    'flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left transition-colors',
    active ? 'bg-surface' : 'hover:bg-highlight-low',
  )
}

function LessonRow({
  lesson,
  active,
  side,
}: {
  lesson: LessonItem
  active: boolean
  side: ReactNode
}) {
  return (
    <>
      <span
        className={cn(
          'font-mono text-[11px]',
          active ? 'text-text' : 'text-subtle',
        )}
      >
        {lesson.number}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-[13px]',
          active && 'font-bold',
        )}
      >
        {lesson.title}
      </span>
      <span className="font-mono text-[11px] text-subtle">{side}</span>
    </>
  )
}

function Tab({
  href,
  active,
  count,
  onClick,
  children,
}: {
  href: Route
  active: boolean
  count: number | null
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <Link
      onClick={onClick}
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[12.5px] transition-colors',
        active
          ? 'bg-surface font-bold shadow-[0_1px_2px_rgb(0_0_0/0.06)]'
          : 'text-subtle hover:text-text',
      )}
    >
      {children}
      {count !== null && (
        <span className="font-mono text-[11px] font-normal text-subtle">
          {count}
        </span>
      )}
    </Link>
  )
}
