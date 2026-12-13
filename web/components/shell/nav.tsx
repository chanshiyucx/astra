'use client'

import { CloseRegular } from '@mingcute/react/core-regular/close'
import { MenuRegular } from '@mingcute/react/core-regular/menu'
import { useRouter } from 'next/navigation'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ThemeToggle } from '@/components/shell/theme-toggle'
import { cn } from '@/lib/cn'

type Nav = {
  markStatsEntry: () => void
  exitStats: () => void
  playingLesson: string | null
  setPlayingLesson: (id: string | null) => void
  open: boolean
  setOpen: (open: boolean) => void
}

const NavContext = createContext<Nav | null>(null)

export function NavProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const enteredStats = useRef(false)
  const markStatsEntry = useCallback(() => {
    enteredStats.current = true
  }, [])
  const exitStats = useCallback(() => {
    setOpen(false)
    // Only go back for an in-app entry. Direct visits resume through Home.
    if (enteredStats.current) router.back()
    else router.replace('/')
  }, [router])
  const [playingLesson, setPlayingLesson] = useState<string | null>(null)
  const value = useMemo(
    () => ({
      open,
      setOpen,
      playingLesson,
      setPlayingLesson,
      markStatsEntry,
      exitStats,
    }),
    [open, playingLesson, markStatsEntry, exitStats],
  )
  return <NavContext value={value}>{children}</NavContext>
}

export function useNav(): Nav {
  const nav = use(NavContext)
  if (!nav) {
    throw new Error('useNav must be used inside <NavProvider>')
  }
  return nav
}

export function usePlayingLesson(lessonId: string | null) {
  const { setPlayingLesson } = useNav()
  useEffect(() => {
    if (!lessonId) return
    setPlayingLesson(lessonId)
    return () => setPlayingLesson(null)
  }, [lessonId, setPlayingLesson])
}

export function Sidebar({ children }: { children: ReactNode }) {
  const { open, setOpen } = useNav()
  const panel = useRef<HTMLElement>(null)
  const start = useRef<{ clientX: number; clientY: number } | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const desktop = window.matchMedia('(min-width: 48rem)')
    const close = () => setOpen(false)
    const previous = document.activeElement
    const main = document.querySelector('main')!
    main.inert = true
    const frame = requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>('[aria-current="page"], button, a')
        ?.focus({ preventScroll: true }),
    )
    desktop.addEventListener('change', close)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog:modal')) {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(frame)
      main.inert = false
      desktop.removeEventListener('change', close)
      window.removeEventListener('keydown', onKey, true)
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true })
    }
  }, [open, setOpen])

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden={!open}
        aria-label="Close navigation"
        onClick={() => setOpen(false)}
        className={cn(
          'fixed inset-0 z-30 bg-text/20 transition-opacity duration-300 md:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <aside
        id="lesson-sidebar"
        ref={panel}
        aria-label="Navigation"
        onTouchStart={(e) => {
          start.current = e.touches.length === 1 ? e.touches[0] : null
        }}
        onTouchEnd={(e) => {
          if (!open || !start.current) return
          const end = e.changedTouches[0]
          const dx = start.current.clientX - end.clientX
          if (dx > 60 && dx > 2 * Math.abs(end.clientY - start.current.clientY))
            setOpen(false)
          start.current = null
        }}
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col gap-5 bg-base px-3 py-5 duration-300 ease-snappy',
          'md:visible md:static md:z-auto md:w-68 md:shrink-0 md:translate-x-0 md:transition-colors',
          open
            ? 'translate-x-0 shadow-card transition-[translate,background-color]'
            : 'invisible -translate-x-full transition-[translate,visibility,background-color]',
        )}
      >
        {children}
      </aside>
    </>
  )
}

export function CloseSidebar() {
  const { setOpen } = useNav()
  return (
    <button
      type="button"
      onClick={() => setOpen(false)}
      aria-label="Close navigation"
      className="grid size-10 place-items-center rounded-lg text-subtle transition hover:bg-overlay hover:text-text motion-safe:active:scale-90 md:hidden"
    >
      <CloseRegular size={18} aria-hidden />
    </button>
  )
}

/**
 * The page's heading on phones. Pages repeat it as a desktop-only `h1`, so
 * exactly one heading is rendered at any width. Without a title it holds a
 * placeholder while the page loads.
 */
export function MobileHeader({ title }: { title?: string }) {
  const { open, setOpen } = useNav()
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-highlight-med px-1.5 md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        aria-controls="lesson-sidebar"
        className="grid size-11 place-items-center rounded-lg text-text transition hover:bg-overlay motion-safe:active:scale-90"
      >
        <MenuRegular size={20} aria-hidden />
      </button>
      {title ? (
        <h1 className="min-w-0 flex-1 py-2 text-center text-md/5 font-bold text-balance">
          {title}
        </h1>
      ) : (
        <span aria-hidden className="flex flex-1 justify-center">
          <span className="h-4 w-1/2 rounded-sm bg-overlay motion-safe:animate-pulse" />
        </span>
      )}
      <ThemeToggle className="size-11" />
    </header>
  )
}
