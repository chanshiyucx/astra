import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'

export const ICON_BUTTON_BASE =
  'grid place-items-center rounded-lg transition motion-safe:active:scale-90'

export const ICON_BUTTON_GHOST = 'text-subtle hover:bg-overlay hover:text-text'

export function IconButton({
  active = false,
  className,
  ...props
}: ComponentProps<'button'> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        ICON_BUTTON_BASE,
        active ? 'bg-accent/15 text-accent' : ICON_BUTTON_GHOST,
        className,
      )}
    />
  )
}
