'use client'

import { ArrowUpRegular } from '@mingcute/react/core-regular/arrow-up'
import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { scrollBehavior } from '@/components/player/use-player'
import { cn } from '@/lib/cn'

/**
 * Floating pill shown while the playing spot is scrolled out of view; it
 * points toward that spot and scrolls back to it.
 *
 * `position` changes whenever the spot moves (null when nothing is playing),
 * and `find` locates it, as for useAutoScroll.
 */
export function ReturnToCurrent({
  scrollRef,
  position,
  find,
  onReturn,
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  position: string | number | null
  find: (container: HTMLDivElement) => HTMLElement | null
  onReturn: () => void
}) {
  const [outside, setOutside] = useState<'above' | 'below' | null>(null)
  const findTarget = useEffectEvent(find)

  useEffect(() => {
    const root = scrollRef.current
    const target = position === null || !root ? null : findTarget(root)
    if (!root || !target) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.rootBounds) return
        setOutside(
          entry.isIntersecting
            ? null
            : entry.boundingClientRect.top < entry.rootBounds.top
              ? 'above'
              : 'below',
        )
      },
      { root },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [scrollRef, position])

  if (position === null || !outside) return null

  return (
    <button
      type="button"
      onClick={() => {
        onReturn()
        const root = scrollRef.current
        if (!root) return
        find(root)?.scrollIntoView({
          block: 'center',
          behavior: scrollBehavior(),
        })
      }}
      className="return-to-word absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-highlight-med bg-surface px-4 py-2.5 text-xs font-bold whitespace-nowrap text-text shadow-card transition hover:border-accent hover:text-accent motion-safe:active:scale-95"
    >
      <ArrowUpRegular
        size={14}
        aria-hidden
        className={cn(
          'transition-transform duration-200',
          outside === 'below' && 'rotate-180',
        )}
      />
      Back to current
    </button>
  )
}
