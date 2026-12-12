import type { ReactNode } from 'react'

export function Card({
  title,
  meta,
  children,
}: {
  title: string
  meta: ReactNode
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="rounded-2xl bg-base px-4 py-5 md:px-6 md:py-5.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">{title}</h2>
        <span className="text-xs text-subtle">{meta}</span>
      </div>
      {children}
    </section>
  )
}
