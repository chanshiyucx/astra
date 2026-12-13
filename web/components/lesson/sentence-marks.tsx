'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import {
  groupMarks,
  nextInGroup,
  type SentenceMark,
} from '@/lib/sentence-marks'

/** Marks closer than one hit target are drawn as one. */
const MIN_GAP = 16
/** Within this share of either end, a tip grows away from the edge. */
const EDGE = 0.15

/**
 * Favorited and explained sentences beside the scrollbar. Close marks merge into
 * one; a group with an explained sentence shows the explain icon, and clicking
 * a group steps through its sentences.
 */
export function SentenceMarks({
  marks,
  duration,
  currentSentence = -1,
  onPick,
}: {
  marks: SentenceMark[]
  duration: number
  currentSentence?: number
  onPick: (mark: SentenceMark) => void
}) {
  const navRef = useRef<HTMLElement>(null)
  const [height, setHeight] = useState<number | null>(null)
  const hasMarks = marks.length > 0 && duration > 0

  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const observer = new ResizeObserver(([entry]) =>
      setHeight(entry.contentRect.height),
    )
    observer.observe(nav)
    return () => observer.disconnect()
  }, [hasMarks])

  if (!hasMarks) {
    return null
  }
  const groups = groupMarks(marks, duration, height, MIN_GAP)
  return (
    <nav
      ref={navRef}
      aria-label="Marked sentences"
      className="pointer-events-none absolute inset-y-4 right-1 w-5 md:right-3"
    >
      {groups.map((group) => {
        const active = group.marks.some((m) => m.id === currentSentence)
        const target = nextInGroup(group, currentSentence)
        const more = group.marks.length - 1
        const kind = target.explained ? 'explained sentence' : 'favorite'
        return (
          <button
            key={group.marks[0].id}
            type="button"
            aria-label={
              more > 0
                ? `${group.marks.length} marked sentences here. Jump to: ${target.text}`
                : `Jump to ${kind}: ${target.text}`
            }
            onClick={() => onPick(target)}
            style={{ top: `${group.at * 100}%` }}
            className="group pointer-events-auto absolute right-0 grid h-4 w-5 -translate-y-1/2 cursor-pointer place-items-end content-center rounded-sm hover:z-10 focus-visible:z-10"
          >
            {group.explained ? (
              <AIFilled
                aria-hidden
                className={cn(
                  'size-3 origin-right transition-[scale,color] duration-150 group-hover:scale-125 group-hover:text-iris group-focus-visible:scale-125 group-focus-visible:text-iris',
                  active ? 'scale-115 text-iris' : 'text-iris/75',
                )}
              />
            ) : (
              <span
                className={cn(
                  'h-0.75 rounded-full transition-[width,background-color] duration-150 group-hover:w-4 group-hover:bg-gold group-focus-visible:w-4 group-focus-visible:bg-gold',
                  active ? 'w-3.5 bg-gold' : 'w-2.5 bg-gold/75',
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                // The whole sentence, wrapped to a readable width.
                'tip absolute right-full mr-2 w-max max-w-72 py-1.5 text-left text-pretty whitespace-normal opacity-0 transition-opacity duration-150 group-focus-visible:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
                // Near the ends of the track, grow away from the edge.
                group.at < EDGE
                  ? 'top-0'
                  : group.at > 1 - EDGE
                    ? 'bottom-0'
                    : 'top-1/2 -translate-y-1/2',
              )}
            >
              {target.text}
              {more > 0 && (
                <span className="mt-0.5 block opacity-60">
                  +{more} more nearby
                </span>
              )}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
