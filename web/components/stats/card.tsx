import type { ReactNode } from 'react'

export function Card({
  title,
  meta,
  children,
}: {
  title: string
  meta?: ReactNode
  children?: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-2xl bg-base px-4 py-5 transition-colors @min-[500px]:px-5 @min-[750px]:px-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">{title}</h2>
        {meta != null && <span className="text-xs text-subtle">{meta}</span>}
      </div>
      {children}
    </section>
  )
}
