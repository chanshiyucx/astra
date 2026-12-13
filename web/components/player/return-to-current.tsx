'use client'

import { ArrowUpRegular } from '@mingcute/react/core-regular/arrow-up'
import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { cn } from '@/lib/cn'
import { scrollBehavior } from '@/lib/dom'

/** Floating pill shown while the current spot is scrolled out of view. */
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
  const [outside, setOutside] = useState<{
    for: string | number
    side: 'above' | 'below'
  } | null>(null)
  const findTarget = useEffectEvent(find)

  useEffect(() => {
    const root = scrollRef.current
    const target = position === null || !root ? null : findTarget(root)
    if (position === null || !root || !target) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.rootBounds) return
        setOutside(
          entry.isIntersecting
            ? null
            : {
                for: position,
                side:
                  entry.boundingClientRect.top < entry.rootBounds.top
                    ? 'above'
                    : 'below',
              },
        )
      },
      { root },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [scrollRef, position])

  const side =
    position !== null && outside?.for === position ? outside.side : null
  if (!side) return null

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
          side === 'below' && 'rotate-180',
        )}
      />
      Back to current
    </button>
  )
}
