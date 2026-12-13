import { useId, type ReactNode } from 'react'

export function Card({
  title,
  meta,
  children,
}: {
  title: string
  meta?: ReactNode
  children?: ReactNode
}) {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-2xl bg-base px-4 py-5 transition-colors @lg:px-5 @3xl:px-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-md font-bold">
          {title}
        </h2>
        {meta != null && <span className="text-xs text-subtle">{meta}</span>}
      </div>
      {children}
    </section>
  )
}
