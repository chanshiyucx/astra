import { cn } from '@/lib/cn'

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-3 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin',
        className,
      )}
    />
  )
}
