import type { Route } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'

type Action = { label: string } & ({ onClick: () => void } | { href: Route })

const ACTION_STYLE =
  'rounded-full bg-accent/12 px-4 py-2 text-xs font-bold text-accent transition hover:bg-accent/20 motion-safe:active:scale-95'

export function Notice({
  children,
  action,
}: {
  children: ReactNode
  action?: Action
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-subtle">
      <div className="max-w-80 text-pretty">{children}</div>
      {action && <NoticeAction action={action} />}
    </div>
  )
}

function NoticeAction({ action }: { action: Action }) {
  if ('href' in action) {
    return (
      <Link href={action.href} className={ACTION_STYLE}>
        {action.label}
      </Link>
    )
  }
  return (
    <button type="button" onClick={action.onClick} className={ACTION_STYLE}>
      {action.label}
    </button>
  )
}
