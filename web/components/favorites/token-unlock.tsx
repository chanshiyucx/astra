'use client'

import { ArrowRightRegular } from '@mingcute/react/core-regular/arrow-right'
import { EyeRegular } from '@mingcute/react/core-regular/eye'
import { EyeCloseRegular } from '@mingcute/react/core-regular/eye-close'
import { LockRegular } from '@mingcute/react/core-regular/lock'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react'
import {
  clearLockout,
  endLockout,
  getLockout,
  getLockoutOnServer,
  recordFailedToken,
  subscribeLockout,
} from '@/components/favorites/token-lockout'
import { cn } from '@/lib/utils/style'

type Status = 'locked' | 'error' | 'idle'

const ICON: Record<Status, string> = {
  locked: 'text-muted',
  error: 'text-love',
  idle: 'text-accent',
}

const FIELD: Record<Status, string> = {
  locked: 'border-highlight-med',
  error:
    'border-love has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-love/20',
  idle: 'border-highlight-med hover:border-highlight-high has-[input:focus-visible]:border-accent has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-accent/20',
}

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-6px)' },
  { transform: 'translateX(5px)' },
  { transform: 'translateX(-3px)' },
  { transform: 'translateX(0)' },
]

type Props = {
  /** Try a token; resolves to whether it was right. */
  onSubmit: (token: string) => Promise<boolean>
  className?: string
}

/**
 * The favorites token: a lock, and one pill-shaped field with show / hide and a submit arrow.
 * A miss shakes the field; three in a row lock it for a while, the arrow's ring counting down.
 */
export function TokenUnlock({ onSubmit, className }: Props) {
  const inputId = useId()
  const messageId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const ringRef = useRef<SVGCircleElement>(null)
  const [value, setValue] = useState('')
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const lockout = useSyncExternalStore(
    subscribeLockout,
    getLockout,
    getLockoutOnServer,
  )
  const locked = lockout !== null
  const status: Status = locked ? 'locked' : error ? 'error' : 'idle'

  useEffect(() => {
    if (!lockout) {
      return
    }
    const remainingMs = Math.max(0, lockout.lockedUntil - Date.now())
    // A negative delay resumes the ring partway through after a reload.
    const animation = ringRef.current?.animate(
      [{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }],
      {
        duration: lockout.durationMs,
        delay: remainingMs - lockout.durationMs,
        easing: 'linear',
        fill: 'forwards',
      },
    )
    const timer = window.setTimeout(() => {
      endLockout()
      inputRef.current?.focus()
    }, remainingMs)
    return () => {
      animation?.cancel()
      window.clearTimeout(timer)
    }
  }, [lockout])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const token = value.trim()
    if (!token || pending || locked) {
      return
    }
    setPending(true)
    const ok = await onSubmit(token).finally(() => setPending(false))
    if (ok) {
      clearLockout()
      return
    }
    recordFailedToken()
    setError(true)
    setValue('')
    inputRef.current?.focus()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      fieldRef.current?.animate(SHAKE, { duration: 320, easing: 'ease-out' })
    }
  }

  // Shown by the field itself (red border and shake, the countdown ring); spoken for screen readers.
  const message = locked ? '错太多次了，稍后再试' : error ? '口令不对' : null

  return (
    <form
      onSubmit={submit}
      className={cn('flex w-full max-w-72 flex-col items-center', className)}
    >
      {/* MingCute icons set `color: currentColor` inline, so the color goes on a wrapper. */}
      <span className={cn('transition-colors duration-200', ICON[status])}>
        <LockRegular size={28} aria-hidden />
      </span>
      <div
        ref={fieldRef}
        className={cn(
          'mt-5 flex h-11 w-full items-center gap-1 rounded-full border bg-overlay/40 py-1 pr-1 pl-4 transition-[border-color,box-shadow] duration-150',
          FIELD[status],
        )}
      >
        <label htmlFor={inputId} className="sr-only">
          收藏口令
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type={visible ? 'text' : 'password'}
          value={value}
          autoFocus
          autoComplete="off"
          placeholder="收藏口令"
          // Read-only rather than disabled, so focus stays in the field.
          readOnly={locked}
          aria-invalid={error || undefined}
          aria-describedby={message ? messageId : undefined}
          onChange={(e) => {
            setValue(e.target.value)
            setError(false)
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
        />
        <button
          type="button"
          disabled={locked}
          onClick={() => setVisible((v) => !v)}
          aria-controls={inputId}
          aria-label={visible ? '隐藏口令' : '显示口令'}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-[color,background-color,opacity] enabled:hover:bg-overlay enabled:hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
        >
          {visible ? (
            <EyeCloseRegular size={16} aria-hidden />
          ) : (
            <EyeRegular size={16} aria-hidden />
          )}
        </button>
        <button
          type="submit"
          disabled={pending || locked || value.trim() === ''}
          aria-label={locked ? '稍后再试' : pending ? '正在验证' : '确定'}
          className={cn(
            'relative grid size-9 shrink-0 place-items-center rounded-full transition-[background-color,color,transform,opacity] duration-150 motion-reduce:transition-none',
            locked || value.trim() === ''
              ? 'cursor-not-allowed bg-overlay text-muted'
              : 'bg-accent text-surface hover:opacity-90 active:scale-95 disabled:cursor-wait disabled:opacity-70 motion-reduce:active:scale-100 dark:text-base',
          )}
        >
          {locked && (
            <svg
              className="absolute inset-0 size-full -rotate-90 text-accent"
              viewBox="0 0 36 36"
              aria-hidden
            >
              <circle
                ref={ringRef}
                cx="18"
                cy="18"
                r="17"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray={1}
              />
            </svg>
          )}
          {pending ? (
            <span
              className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
              aria-hidden
            />
          ) : (
            <ArrowRightRegular size={16} aria-hidden />
          )}
        </button>
      </div>
      <p id={messageId} role="alert" className="sr-only">
        {message}
      </p>
    </form>
  )
}
