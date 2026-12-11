'use client'

import { MenuRegular } from '@mingcute/react/core-regular/menu'
import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { ThemeToggle } from '@/components/theme'
import { cn } from '@/lib/utils/style'

type Nav = {
  open: boolean
  setOpen: (open: boolean) => void
  /**
   * The lesson in focus, kept across the sidebar's two tabs: the one open under 全部课程,
   * or the one the favorites list is at. Null before any lesson has been picked.
   */
  lesson: string | null
  setLesson: (lesson: string | null) => void
}

const NavContext = createContext<Nav | null>(null)

/** Whether the sidebar is open as a drawer (only phones use it), and the lesson in focus. */
export function NavProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [lesson, setLesson] = useState<string | null>(null)
  return (
    <NavContext value={{ open, setOpen, lesson, setLesson }}>
      {children}
    </NavContext>
  )
}

export function useNav(): Nav {
  const nav = use(NavContext)
  if (!nav) {
    throw new Error('useNav must be used inside <NavProvider>')
  }
  return nav
}

/** A column beside the reading card from md up, a drawer below. */
export function Sidebar({ children }: { children: ReactNode }) {
  const { open, setOpen } = useNav()

  useEffect(() => {
    if (!open) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="关闭侧栏"
        onClick={() => setOpen(false)}
        className={cn(
          'fixed inset-0 z-30 bg-text/20 transition-opacity duration-300 md:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col gap-5 bg-base px-4 py-5 transition-[translate,visibility] duration-300',
          'md:visible md:static md:z-auto md:w-68 md:shrink-0 md:translate-x-0 md:pr-4 md:pl-5 md:transition-none',
          open ? 'translate-x-0 shadow-card' : 'invisible -translate-x-full',
        )}
      >
        {children}
      </aside>
    </>
  )
}

/** The phone's top bar: opens the sidebar, shows the title. */
export function MobileHeader({ title }: { title: string }) {
  const { setOpen } = useNav()
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-highlight-med px-1.5 md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="打开侧栏"
        className="grid size-11 place-items-center rounded-[10px] text-text"
      >
        <MenuRegular size={20} aria-hidden />
      </button>
      <span className="min-w-0 flex-1 truncate text-center text-[15px] font-bold">
        {title}
      </span>
      <ThemeToggle className="size-11" />
    </header>
  )
}
