import { cn } from '@/lib/cn'

const paragraphs = [
  [98, 94, 100, 62],
  [95, 99, 48],
  [100, 96, 93, 98, 74],
]

export function ReaderSkeleton({ withTitle = false }: { withTitle?: boolean }) {
  return (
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
          {paragraphs[i % paragraphs.length].map((width, line) => (
            <div
              key={line}
              className="h-4 rounded-sm bg-overlay"
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
