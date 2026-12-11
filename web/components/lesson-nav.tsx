'use client'

import { SearchRegular } from '@mingcute/react/core-regular/search'
import type { Route } from 'next'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useNav } from '@/components/nav'
import { formatTime } from '@/lib/timeline'
import { cn } from '@/lib/utils/style'

export type LessonItem = {
  id: string
  number: string | null
  title: string
  /** Milliseconds. */
  duration: number
}

/** Search box and lesson list; "/" focuses the search. */
export function LessonNav({ lessons }: { lessons: LessonItem[] }) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const pathname = usePathname()
  const { setOpen } = useNav()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      if (
        e.target instanceof Element &&
        e.target.closest('input, select, textarea, [contenteditable]')
      ) {
        return
      }
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const q = query.trim().toLowerCase()
  const shown = q
    ? lessons.filter(
        (l) => l.title.toLowerCase().includes(q) || l.number?.includes(q),
      )
    : lessons

  return (
    <>
      <label className="flex h-[38px] shrink-0 items-center gap-2 rounded-[10px] bg-surface pr-2.5 pl-3 text-subtle ring-1 ring-highlight-med transition-shadow ring-inset focus-within:ring-accent">
        <SearchRegular size={16} aria-hidden />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索课程"
          aria-label="搜索课程"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-subtle"
        />
        <kbd className="rounded-[5px] px-1.5 py-px font-mono text-[11px] ring-1 ring-highlight-med ring-inset max-md:hidden">
          /
        </kbd>
      </label>

      <nav
        aria-label="课程列表"
        className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-1"
      >
        <div className="flex justify-between px-2 pb-1.5 text-xs text-subtle">
          <span>全部课程</span>
          <span className="font-mono">{lessons.length}</span>
        </div>
        {shown.length === 0 ? (
          <p className="px-2 py-1 text-[13px] text-subtle">
            {lessons.length === 0 ? '还没有课程' : '没有匹配的课程'}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {shown.map((lesson) => {
              const href = `/lessons/${lesson.id}` as Route
              const active = pathname === href
              return (
                <li key={lesson.id}>
                  <Link
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex h-9 items-center gap-2.5 rounded-[9px] px-2.5 transition-colors',
                      active ? 'bg-surface' : 'hover:bg-highlight-low',
                    )}
                  >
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
                    <span className="font-mono text-[11px] text-subtle">
                      {formatTime(lesson.duration / 1000)}
                    </span>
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
