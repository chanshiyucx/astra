'use client'

import { ArrowRightRegular } from '@mingcute/react/core-regular/arrow-right'
import { EyeRegular } from '@mingcute/react/core-regular/eye'
import { EyeCloseRegular } from '@mingcute/react/core-regular/eye-close'
import { LockRegular } from '@mingcute/react/core-regular/lock'
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type RefObject,
} from 'react'
import { cn } from '@/lib/cn'
import {
  clearLockout,
  getLockout,
  getLockoutOnServer,
  recordFailedToken,
  scheduleLockoutEnd,
  subscribeLockout,
} from '@/lib/favorites/lockout'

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

const MESSAGES = {
  locked: '错太多次了，稍后再试',
  'wrong-token': '口令不对',
  unavailable: '暂时无法验证口令，请稍后再试',
}

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-6px)' },
  { transform: 'translateX(5px)' },
  { transform: 'translateX(-3px)' },
  { transform: 'translateX(0)' },
]

function useLockoutCountdown(
  ringRef: RefObject<SVGCircleElement | null>,
  onExpire: () => void,
) {
  const lockout = useSyncExternalStore(
    subscribeLockout,
    getLockout,
    getLockoutOnServer,
  )
  const handleExpire = useEffectEvent(onExpire)

  useEffect(() => {
    if (!lockout) {
      return
    }
    const { lockedUntil, durationMs } = lockout
    const remaining = Math.max(0, lockedUntil - Date.now())
    // Resume the countdown using a negative delay.
    const animation = ringRef.current?.animate(
      [{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }],
      {
        duration: durationMs,
        delay: remaining - durationMs,
        easing: 'linear',
        fill: 'forwards',
      },
    )
    const cancelTimer = scheduleLockoutEnd(lockedUntil, handleExpire)
    return () => {
      animation?.cancel()
      cancelTimer()
    }
  }, [lockout, ringRef])

  return lockout !== null
}

function SubmitButton({
  locked,
  pending,
  blocked,
  ringRef,
}: {
  locked: boolean
  pending: boolean
  blocked: boolean
  ringRef: RefObject<SVGCircleElement | null>
}) {
  const label = locked ? '稍后再试' : pending ? '正在验证' : '确定'
  return (
    <button
      type="submit"
      disabled={pending || blocked}
      aria-label={label}
      className={cn(
        'relative grid size-9 shrink-0 place-items-center rounded-full transition-[background-color,color,transform,opacity] duration-150 motion-reduce:transition-none',
        blocked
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
  )
}

type Props = {
  onSubmit: (token: string) => Promise<boolean>
  className?: string
}

export function TokenUnlock({ onSubmit, className }: Props) {
  const inputId = useId()
  const messageId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const ringRef = useRef<SVGCircleElement>(null)
  const [value, setValue] = useState('')
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<'wrong-token' | 'unavailable' | null>(null)
  const locked = useLockoutCountdown(ringRef, () => inputRef.current?.focus())

  const status: Status = locked ? 'locked' : error ? 'error' : 'idle'
  const token = value.trim()
  const blocked = locked || !token
  const message = locked ? MESSAGES.locked : error && MESSAGES[error]

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pending || blocked) {
      return
    }
    setPending(true)
    let accepted: boolean
    try {
      accepted = await onSubmit(token)
    } catch (err) {
      console.error(err)
      setError('unavailable')
      setPending(false)
      return
    }
    setPending(false)
    if (accepted) {
      clearLockout()
      return
    }
    recordFailedToken()
    setError('wrong-token')
    setValue('')
    inputRef.current?.focus()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      fieldRef.current?.animate(SHAKE, { duration: 320, easing: 'ease-out' })
    }
  }

  return (
    <form
      onSubmit={submit}
      className={cn('flex w-full max-w-72 flex-col items-center', className)}
    >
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
          readOnly={locked || pending}
          aria-invalid={error === 'wrong-token' || undefined}
          aria-describedby={message ? messageId : undefined}
          onChange={(e) => {
            setValue(e.target.value)
            setError(null)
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
        <SubmitButton
          locked={locked}
          pending={pending}
          blocked={blocked}
          ringRef={ringRef}
        />
      </div>
      <p
        id={messageId}
        role="alert"
        className={
          error === 'unavailable' ? 'mt-2 text-sm text-love' : 'sr-only'
        }
      >
        {message}
      </p>
    </form>
  )
}

const DIALOG_LIGHT_DISMISS = { closedby: 'any' } as Record<string, string>

export function TokenDialog({
  onSubmit,
  onClose,
}: {
  onSubmit: (token: string) => Promise<boolean>
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Ignore drags that start inside the dialog on browsers without closedby.
  const pressedOutside = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      {...DIALOG_LIGHT_DISMISS}
      aria-label="输入收藏口令"
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Fallback for browsers without native closedby="any" support (e.g. Safari).
        if (
          'closedBy' in HTMLDialogElement.prototype ||
          !pressedOutside.current ||
          e.target !== e.currentTarget
        ) {
          return
        }
        const rect = e.currentTarget.getBoundingClientRect()
        const inside =
          rect.top <= e.clientY &&
          e.clientY <= rect.bottom &&
          rect.left <= e.clientX &&
          e.clientX <= rect.right
        if (!inside) {
          e.currentTarget.close()
        }
      }}
      // Ignore the close event from Strict Mode's effect replay.
      onClose={(e) => {
        if (!e.currentTarget.open) {
          onClose()
        }
      }}
      className="m-auto w-[min(calc(100%-3rem),24rem)] rounded-2xl border-0 bg-base p-0 text-text shadow-card backdrop:bg-text/20 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex justify-center p-8">
        <TokenUnlock onSubmit={onSubmit} />
      </div>
    </dialog>
  )
}
