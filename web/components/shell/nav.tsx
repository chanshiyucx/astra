'use client'

import { CloseRegular } from '@mingcute/react/core-regular/close'
import { MenuRegular } from '@mingcute/react/core-regular/menu'
import { useRouter } from 'next/navigation'
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent,
} from 'react'
import { ThemeToggle } from '@/components/shell/theme-toggle'
import { IconButton } from '@/components/ui/icon-button'
import { cn } from '@/lib/cn'
import { listen } from '@/lib/dom'

type NavActions = {
  markStatsEntry: () => void
  exitStats: () => void
  setOpen: (open: boolean) => void
}

type Nav = NavActions & {
  open: boolean
}

const NavOpenContext = createContext<boolean | null>(null)
const NavActionsContext = createContext<NavActions | null>(null)
const PlayingLessonContext = createContext<string | null | undefined>(undefined)
const SetPlayingLessonContext = createContext<
  ((id: string | null) => void) | null
>(null)

export function NavProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const enteredStats = useRef(false)
  const markStatsEntry = () => {
    enteredStats.current = true
  }
  const exitStats = () => {
    setOpen(false)
    // Only go back for an in-app entry. Direct visits resume through Home.
    if (enteredStats.current) router.back()
    else router.replace('/')
  }
  return (
    <NavActionsContext value={{ setOpen, markStatsEntry, exitStats }}>
      <NavOpenContext value={open}>
        <PlayingProvider>{children}</PlayingProvider>
      </NavOpenContext>
    </NavActionsContext>
  )
}

function PlayingProvider({ children }: { children: ReactNode }) {
  const [playingLesson, setPlayingLesson] = useState<string | null>(null)
  return (
    <SetPlayingLessonContext value={setPlayingLesson}>
      <PlayingLessonContext value={playingLesson}>
        {children}
      </PlayingLessonContext>
    </SetPlayingLessonContext>
  )
}

export function useNavActions(): NavActions {
  const actions = use(NavActionsContext)
  if (!actions)
    throw new Error('useNavActions must be used inside <NavProvider>')
  return actions
}

export function useNav(): Nav {
  const open = use(NavOpenContext)
  const actions = useNavActions()
  if (open === null) throw new Error('useNav must be used inside <NavProvider>')
  return { open, ...actions }
}

export function usePlayingLessonId(): string | null {
  const playingLesson = use(PlayingLessonContext)
  if (playingLesson === undefined) {
    throw new Error('usePlayingLessonId must be used inside <NavProvider>')
  }
  return playingLesson
}

export function usePlayingLesson(lessonId: string | null) {
  const setPlayingLesson = use(SetPlayingLessonContext)
  if (!setPlayingLesson) {
    throw new Error('usePlayingLesson must be used inside <NavProvider>')
  }
  useEffect(() => {
    if (!lessonId) return
    setPlayingLesson(lessonId)
    return () => setPlayingLesson(null)
  }, [lessonId, setPlayingLesson])
}

export function Sidebar({ children }: { children: ReactNode }) {
  const { open, setOpen } = useNav()
  const panel = useRef<HTMLElement>(null)
  const swipe = useSwipeLeft(() => setOpen(false))

  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia('(min-width: 48rem)')
    const close = () => setOpen(false)
    const previous = document.activeElement
    const main = document.querySelector('main')
    if (main) main.inert = true
    const frame = requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>('[aria-current="page"], button, a')
        ?.focus({ preventScroll: true }),
    )
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog:modal')) {
        e.preventDefault()
        setOpen(false)
      }
    }
    const ac = new AbortController()
    listen(desktop, { change: close }, ac.signal)
    listen(window, { keydown: onKey }, ac.signal, { capture: true })
    return () => {
      ac.abort()
      cancelAnimationFrame(frame)
      if (main) main.inert = false
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true })
      }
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
        {...swipe}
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

/** A mostly horizontal leftward swipe of at least 60px. */
function useSwipeLeft(onSwipe: () => void) {
  const start = useRef<{ clientX: number; clientY: number } | null>(null)
  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const touch = e.touches.length === 1 ? e.touches[0] : null
      start.current = touch
        ? { clientX: touch.clientX, clientY: touch.clientY }
        : null
    },
    onTouchCancel: () => {
      start.current = null
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const from = start.current
      start.current = null
      const to = e.changedTouches[0]
      if (!from || !to) return
      const dx = from.clientX - to.clientX
      if (dx > 60 && dx > 2 * Math.abs(to.clientY - from.clientY)) onSwipe()
    },
  }
}

export function CloseSidebar() {
  const { setOpen } = useNavActions()
  return (
    <IconButton
      onClick={() => setOpen(false)}
      aria-label="Close navigation"
      className="size-10 md:hidden"
    >
      <CloseRegular size={18} aria-hidden />
    </IconButton>
  )
}

/** Mobile heading (desktop renders its own `h1`); shows a placeholder when `title` is omitted. */
export function MobileHeader({ title }: { title?: string }) {
  const { open, setOpen } = useNav()
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-1 border-b border-highlight-med px-1.5 md:hidden">
      <IconButton
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        aria-controls="lesson-sidebar"
        className="size-11 text-text"
      >
        <MenuRegular size={20} aria-hidden />
      </IconButton>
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
