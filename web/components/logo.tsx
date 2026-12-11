import { cn } from '@/lib/utils/style'

/** A sound wave on the accent tile. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      aria-hidden
      className={cn('size-7 shrink-0', className)}
    >
      <rect width="28" height="28" rx="8" className="fill-accent" />
      <g className="fill-surface dark:fill-base">
        <rect x="7" y="11" width="2.4" height="6" rx="1.2" />
        <rect x="11" y="8" width="2.4" height="12" rx="1.2" />
        <rect x="15" y="10" width="2.4" height="8" rx="1.2" />
        <rect x="19" y="12.5" width="2.4" height="3" rx="1.2" />
      </g>
    </svg>
  )
}
