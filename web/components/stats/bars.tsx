import { cn } from '@/lib/cn'

/** A bar per value, scaled to the largest; empty values show as a flat line. */
export function Bars({
  values,
  highlight,
  labels,
  describe,
  showValues = false,
  gap = 'gap-1.5',
}: {
  values: number[]
  highlight: number | null
  labels: string[]
  describe: (ms: number, i: number) => string
  showValues?: boolean
  gap?: string
}) {
  const max = Math.max(...values, 1)
  return (
    <>
      <div
        className={cn('mt-4.5 grid h-33 items-end', gap)}
        style={{ gridTemplateColumns: `repeat(${values.length}, 1fr)` }}
      >
        {values.map((ms, i) => (
          <div
            key={i}
            title={describe(ms, i)}
            className="flex h-full flex-col items-center justify-end gap-1"
          >
            {showValues && (
              <span className="font-mono text-[10px] text-subtle">
                {ms > 0 ? formatHours(ms) : ''}
              </span>
            )}
            <span
              className={cn(
                'w-full max-w-5.5 rounded-t-[4px] rounded-b-xs',
                ms === 0
                  ? 'bg-highlight-med'
                  : i === highlight
                    ? 'bg-accent'
                    : 'bg-accent/40',
              )}
              style={{
                height: ms > 0 ? `max(4px, ${(ms / max) * 80}%)` : '2px',
              }}
            />
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className={cn(
          'mt-1.5 font-mono text-[10.5px] text-subtle',
          labels.length === values.length
            ? cn('grid text-center', gap)
            : 'flex justify-between',
        )}
        style={
          labels.length === values.length
            ? { gridTemplateColumns: `repeat(${values.length}, 1fr)` }
            : undefined
        }
      >
        {labels.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </>
  )
}

function formatHours(ms: number): string {
  const h = ms / 3_600_000
  return h >= 10 ? String(Math.round(h)) : h < 0.1 ? '<0.1' : h.toFixed(1)
}
