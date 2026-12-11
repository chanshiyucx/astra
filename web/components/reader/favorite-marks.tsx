'use client'

export type FavoriteMark = { id: number; start: number; text: string }

/**
 * Along the right edge of the text: a tick for each favorite sentence, as far down as it is
 * into the audio (its start over the lesson's length). A tick takes the reader there.
 */
export function FavoriteMarks({
  marks,
  duration,
  onPick,
}: {
  marks: FavoriteMark[]
  /** The lesson's length, ms. */
  duration: number
  onPick: (mark: FavoriteMark) => void
}) {
  if (marks.length === 0 || duration <= 0) {
    return null
  }
  return (
    <nav
      aria-label="收藏的句子"
      className="pointer-events-none absolute inset-y-4 right-1 w-4 md:right-3"
    >
      {marks.map((m) => (
        <button
          key={m.id}
          type="button"
          title={m.text}
          aria-label={`跳到收藏：${m.text}`}
          onClick={() => onPick(m)}
          style={{ top: `${Math.min((m.start / duration) * 100, 100)}%` }}
          className="group pointer-events-auto absolute right-0 grid h-3 w-4 -translate-y-1/2 cursor-pointer place-items-end content-center rounded-sm"
        >
          <span className="h-[3px] w-2.5 rounded-full bg-gold/80 transition-[width,background-color] duration-150 group-hover:w-4 group-hover:bg-gold group-focus-visible:w-4 group-focus-visible:bg-gold" />
        </button>
      ))}
    </nav>
  )
}
