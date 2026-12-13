import { cn } from '@/lib/cn'

// Line widths, in percent, cycled through the skeleton's paragraphs.
const PARAGRAPHS = [
  [98, 94, 100, 62],
  [95, 99, 48],
  [100, 96, 93, 98, 74],
]

export function ReaderSkeleton({ withTitle = false }: { withTitle?: boolean }) {
  return (
    <>
      <div
        className={cn(
          'mx-auto min-h-0 w-full max-w-180 flex-1 space-y-6 overflow-hidden mask-b-from-80% px-6 motion-safe:animate-pulse md:px-10',
          withTitle ? 'pt-6 md:pt-10 lg:pt-16' : 'pt-8 md:pt-14',
        )}
        aria-hidden
      >
        {withTitle && (
          <div className="mb-8 h-9 w-2/3 rounded-sm bg-overlay max-md:hidden" />
        )}
        {Array.from({ length: 18 }, (_, i) => (
          <div key={i} className="space-y-3">
            {PARAGRAPHS[i % PARAGRAPHS.length].map((width, line) => (
              <div
                key={line}
                className="h-4 rounded-sm bg-overlay"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        ))}
      </div>
      <div aria-hidden className="player-frame">
        <div className="absolute inset-x-0 top-0 h-0.75 -translate-y-1/2 bg-highlight-med/60" />
        <div className="mx-auto grid max-w-160 grid-cols-[1fr_auto_1fr] items-center motion-safe:animate-pulse">
          <div className="flex items-center gap-1.5">
            <span className="size-8 rounded-lg bg-overlay/70 md:size-7" />
            <span className="size-8 rounded-lg bg-overlay/70 md:size-7" />
          </div>
          <div className="flex items-center gap-2 md:gap-4">
            <span className="size-8 rounded-full bg-overlay/70" />
            <span className="size-12 rounded-full bg-overlay md:size-10" />
            <span className="size-8 rounded-full bg-overlay/70" />
          </div>
          <span className="ml-auto h-3.5 w-16 rounded-sm bg-overlay/70" />
        </div>
      </div>
    </>
  )
}
