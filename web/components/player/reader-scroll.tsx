import type { ReactNode, Ref } from 'react'
import { cn } from '@/lib/cn'

export function ReaderScroll({
  ref,
  onManualScroll,
  className,
  children,
}: {
  ref: Ref<HTMLDivElement>
  onManualScroll: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <div
      ref={ref}
      data-scroll-root
      onWheel={onManualScroll}
      onTouchMove={onManualScroll}
      className="scroll-fade min-h-0 flex-1 scrollbar-gutter-both overflow-y-auto"
    >
      <article
        className={cn(
          'mx-auto max-w-180 px-6 pb-[40dvh] md:px-10 md:pt-10 lg:pt-16',
          className,
        )}
      >
        {children}
      </article>
    </div>
  )
}
