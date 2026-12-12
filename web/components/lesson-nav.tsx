'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import { useFavoritesContext } from '@/components/favorites-provider'
import { useNav } from '@/components/nav'
import { useProgress } from '@/lib/progress'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

export type LessonItem = {
  id: string
  number: string | null
  title: string
  /** Milliseconds. */
  duration: number
}

const FAVORITES = '/favorites'

/**
 * Two tabs over one lesson list. 全部课程: a lesson opens its text. 我的收藏: the page lists
 * every favorite sentence, and a lesson scrolls it to that lesson's.
 */
export function LessonNav({ lessons }: { lessons: LessonItem[] }) {
  const pathname = usePathname()
  const { setOpen } = useNav()
  const focus = useProgress((s) => s.lesson)
  const favoritesAt = useProgress((s) => s.favorites?.lesson ?? null)
  const setLesson = useProgress((s) => s.setLesson)
  const jumpFavorites = useProgress((s) => s.jumpFavorites)
  const { favorites, status } = useFavoritesContext()
  const onFavorites = pathname === FAVORITES
  // The slug of the lesson open now; the path has it URL-encoded.
  const path = /^\/lessons\/([^/]+)$/.exec(pathname)
  const opened = path ? decodeURIComponent(path[1]) : null

  // The lesson open now is the one the favorites tab starts at.
  useEffect(() => {
    if (opened) {
      setLesson(opened)
    }
  }, [opened, setLesson])

  const counts = status === 'ready'
  const total = Object.values(favorites.lessons).reduce(
    (n, list) => n + list.length,
    0,
  )
  const lessonsHref = (focus ? `/lessons/${focus}` : '/') as Route

  return (
    <>
      <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-[11px] bg-overlay p-[3px]">
        <Tab href={lessonsHref} active={!onFavorites} count={lessons.length}>
          全部课程
        </Tab>
        <Tab
          href={FAVORITES}
          active={onFavorites}
          count={counts ? total : null}
          // Arriving from a lesson: the list goes to that lesson's favorites, if it has any.
          onClick={() => !onFavorites && focus && jumpFavorites(focus, 'keep')}
        >
          我的收藏
        </Tab>
      </div>

      <nav
        aria-label="课程列表"
        className="-mx-1 -mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-1"
      >
        {lessons.length === 0 ? (
          <p className="px-2 py-1 text-[13px] text-subtle">还没有课程</p>
        ) : (
          <ul className="space-y-0.5">
            {lessons.map((lesson) => {
              if (onFavorites) {
                // Until favorites have loaded (no token yet, say) there is nothing to go to.
                // The lesson the list's place is in, which is not always the one in focus.
                const count = favorites.lessons[lesson.id]?.length ?? 0
                const active = counts && lesson.id === favoritesAt
                return (
                  <li key={lesson.id}>
                    <button
                      type="button"
                      disabled={!counts || count === 0}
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
                        side={counts ? count || '–' : ''}
                      />
                    </button>
                  </li>
                )
              }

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
