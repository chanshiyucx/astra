import { cn } from '@/lib/cn'

export function ReaderSkeleton({ withTitle = false }: { withTitle?: boolean }) {
  return (
    <div
      className={cn(
        'mx-auto w-full max-w-180 space-y-4 px-6 md:px-10',
        withTitle ? 'pt-6 md:pt-16' : 'pt-8 md:pt-14',
      )}
      aria-hidden
    >
      {withTitle && (
        <div className="mb-10 h-9 w-2/3 animate-pulse rounded bg-overlay max-md:hidden" />
      )}
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="h-5 animate-pulse rounded bg-overlay"
          style={{ width: `${90 - i * 12}%` }}
        />
      ))}
    </div>
  )
}
