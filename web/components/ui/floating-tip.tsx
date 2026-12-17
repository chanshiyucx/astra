import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { insetLeft } from '@/lib/dom'

/** Clamped floating bubble for scrubbers and chart tooltips. */
export function FloatingTip({
  left,
  inset,
  bottom,
  className,
  children,
}: {
  left?: string
  inset?: number
  bottom?: CSSProperties['bottom']
  className?: string
  children: ReactNode
}) {
  const style: CSSProperties = {}
  if (left !== undefined) {
    style.left = inset === undefined ? left : insetLeft(left, inset)
  }
  if (bottom !== undefined) style.bottom = bottom
  return (
    <span aria-hidden className={cn('floating-tip', className)} style={style}>
      {children}
    </span>
  )
}
