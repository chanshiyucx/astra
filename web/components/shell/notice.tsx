import type { ReactNode } from 'react'

/** A short centered message that fills the reading area: empty, off or failed states. */
export function Notice({
  children,
  action,
}: {
  children: ReactNode
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-subtle">
      <div className="max-w-80 text-pretty">{children}</div>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="rounded-full bg-accent/12 px-4 py-2 text-xs font-bold text-accent transition hover:bg-accent/20 motion-safe:active:scale-95"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
