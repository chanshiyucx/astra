'use client'

import { cn } from '@/lib/cn'

export type FavoriteMark = { id: number; start: number; text: string }

export function FavoriteMarks({
  marks,
  duration,
  currentSentence = -1,
  onPick,
}: {
  marks: FavoriteMark[]
  duration: number
  currentSentence?: number
  onPick: (mark: FavoriteMark) => void
}) {
  if (marks.length === 0 || duration <= 0) {
    return null
  }
  return (
    <nav
      aria-label="Favorite sentences"
      className="pointer-events-none absolute inset-y-4 right-1 w-5 md:right-3"
    >
      {marks.map((m) => {
        const active = m.id === currentSentence
        return (
          <button
            key={m.id}
            type="button"
            aria-label={`Jump to favorite: ${m.text}`}
            onClick={() => onPick(m)}
            style={{ top: `${Math.min((m.start / duration) * 100, 100)}%` }}
            className="group pointer-events-auto absolute right-0 grid h-4 w-5 -translate-y-1/2 cursor-pointer place-items-end content-center rounded-sm hover:z-10 focus-visible:z-10"
          >
            <span
              className={cn(
                'h-0.75 rounded-full transition-[width,background-color] duration-150 group-hover:w-4 group-hover:bg-gold group-focus-visible:w-4 group-focus-visible:bg-gold',
                active ? 'w-3.5 bg-gold' : 'w-2.5 bg-gold/75',
              )}
            />
            <span
              aria-hidden
              className="tip absolute top-1/2 right-full mr-2 max-w-56 -translate-y-1/2 truncate opacity-0 transition-opacity duration-150 group-focus-visible:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
            >
              {m.text}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
