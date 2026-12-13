'use client'

import { MoonStarsRegular } from '@mingcute/react/core-regular/moon-stars'
import { SunRegular } from '@mingcute/react/core-regular/sun'
import { useTheme } from 'next-themes'
import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { cn } from '@/lib/cn'

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()

  const reveal = useRef<ViewTransition | null>(null)

  const toggle = (button: HTMLButtonElement) => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark'
    if (
      !document.startViewTransition ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setTheme(next)
      return
    }

    const rect = button.getBoundingClientRect()
    const root = document.documentElement
    root.dataset.themeReveal = ''
    root.style.setProperty(
      '--theme-origin',
      `${rect.left + rect.width / 2}px ${rect.top + rect.height / 2}px`,
    )
    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(next))
    })
    reveal.current = transition
    void transition.finished.then(() => {
      if (reveal.current !== transition) return
      reveal.current = null
      delete root.dataset.themeReveal
      root.style.removeProperty('--theme-origin')
    })
  }

  // Both icons are rendered and CSS shows the right one, so server and client markup match.
  return (
    <button
      type="button"
      onClick={(e) => toggle(e.currentTarget)}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-overlay hover:text-text',
        className,
      )}
      aria-label="Switch theme"
      title="Light / dark"
    >
      <MoonStarsRegular
        size={18}
        className="col-start-1 row-start-1 transition duration-250 dark:scale-50 dark:rotate-90 dark:opacity-0"
        aria-hidden
      />
      <SunRegular
        size={18}
        className="col-start-1 row-start-1 scale-50 -rotate-90 opacity-0 transition duration-250 dark:scale-100 dark:rotate-0 dark:opacity-100"
        aria-hidden
      />
    </button>
  )
}
