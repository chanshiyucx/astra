'use client'

import { Delete2Regular } from '@mingcute/react/core-regular/delete-2'
import { Refresh2Regular } from '@mingcute/react/core-regular/refresh-2'
import { useEffect, useState, type ReactNode } from 'react'
import {
  ICON_BUTTON_BASE,
  ICON_BUTTON_GHOST,
  IconButton,
} from '@/components/ui/icon-button'
import { cn } from '@/lib/cn'

const TOOL_SIZE = 'size-9 [--tip-gap:1.75rem] xl:size-8'

export function ToolButton({
  label,
  tip = false,
  pressed,
  onClick,
  className,
  children,
}: {
  label: string
  tip?: boolean
  pressed?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <IconButton
      aria-label={label}
      aria-pressed={pressed}
      data-tip={tip ? label : undefined}
      onClick={onClick}
      className={cn(TOOL_SIZE, className)}
    >
      {children}
    </IconButton>
  )
}

export function ExplanationActions({
  deleting,
  canExplain,
  onRegenerate,
  onDelete,
}: {
  deleting: boolean
  canExplain: boolean
  onRegenerate: () => void
  onDelete: () => void
}) {
  if (deleting) {
    return (
      <span role="status" className="text-xs text-subtle">
        Deleting…
      </span>
    )
  }
  return (
    <>
      {canExplain && (
        <ConfirmButton
          label="Regenerate"
          confirm="Regenerate?"
          tone="iris"
          onConfirm={onRegenerate}
        >
          <Refresh2Regular size={16} aria-hidden />
        </ConfirmButton>
      )}
      <ConfirmButton
        label="Delete explanation"
        confirm="Delete?"
        tone="love"
        onConfirm={onDelete}
      >
        <Delete2Regular size={16} aria-hidden />
      </ConfirmButton>
    </>
  )
}

const CONFIRM_TONE = {
  iris: 'bg-iris/14 text-iris hover:bg-iris/22',
  love: 'bg-love/12 text-love hover:bg-love/20',
}

const DISARM_AFTER_MS = 4000

function ConfirmButton({
  label,
  confirm,
  tone,
  onConfirm,
  children,
}: {
  label: string
  confirm: string
  tone: keyof typeof CONFIRM_TONE
  onConfirm: () => void
  children: ReactNode
}) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), DISARM_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [armed])

  return (
    <button
      type="button"
      aria-label={armed ? `Confirm: ${label}` : label}
      data-tip={armed ? undefined : label}
      data-tip-align={armed ? undefined : 'end'}
      onMouseDown={(e) => {
        // Safari never focuses a pressed button and blurs the focused one, so
        // the second press would disarm this before its click arrives.
        if (armed) e.preventDefault()
      }}
      onBlur={() => setArmed(false)}
      onKeyDown={(e) => {
        if (armed && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setArmed(false)
        }
      }}
      onClick={(e) => {
        if (armed) {
          setArmed(false)
          onConfirm()
          return
        }
        // Ensure Safari/Firefox focus the button so clicking elsewhere disarms it.
        e.currentTarget.focus({ preventScroll: true })
        setArmed(true)
      }}
      className={
        armed
          ? cn(
              'inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition motion-safe:active:scale-95 xl:h-8 [&_svg]:size-3.5',
              CONFIRM_TONE[tone],
            )
          : cn(ICON_BUTTON_BASE, ICON_BUTTON_GHOST, TOOL_SIZE)
      }
    >
      {children}
      {armed && confirm}
    </button>
  )
}
