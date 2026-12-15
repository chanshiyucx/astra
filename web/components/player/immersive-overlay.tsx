'use client'

import { PauseFilled } from '@mingcute/react/core-filled/pause'
import { PlayFilled } from '@mingcute/react/core-filled/play'
import { FullscreenExitRegular } from '@mingcute/react/core-regular/fullscreen-exit'
import { RepeatOneRegular } from '@mingcute/react/core-regular/repeat-one'
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { IconButton } from '@/components/ui/icon-button'
import { cn } from '@/lib/cn'
import { canHover, listen } from '@/lib/dom'
import { isImmersive, setImmersive, subscribeImmersive } from '@/lib/immersive'
import type { Loop, LoopState } from '@/lib/playback'

const HINT_MS = 1800
const FLASH_MS = 650
const IDLE_MS = 2000

type FeedbackState = {
  playing: boolean
  mode: Loop['kind'] | null
  pendingA: number | null
}

type Flash = { id: number; icon: ReactNode; label?: string }

function flashFor(
  was: FeedbackState,
  now: FeedbackState,
): Omit<Flash, 'id'> | null {
  if (now.pendingA !== null && now.pendingA !== was.pendingA) {
    return { icon: 'A', label: 'Press B to set the end' }
  }
  if (was.mode !== now.mode) {
    if (now.mode === 'sentence') {
      return { icon: <RepeatOneRegular size={26} />, label: 'Loop sentence' }
    }
    if (now.mode === 'range') return { icon: 'A–B', label: 'Loop range' }
    return {
      icon: was.mode === 'sentence' ? <RepeatOneRegular size={26} /> : 'A–B',
      label: 'Loop off',
    }
  }
  if (was.pendingA !== null && now.pendingA === null) {
    return { icon: 'A', label: 'A cleared' }
  }
  if (was.playing !== now.playing) {
    return {
      icon: now.playing ? <PlayFilled size={26} /> : <PauseFilled size={26} />,
    }
  }
  return null
}

type Props = { playing: boolean; loopState: LoopState }

export function ImmersiveOverlay(props: Props) {
  const on = useSyncExternalStore(subscribeImmersive, isImmersive, () => false)
  return on ? <OverlayContent {...props} /> : null
}

function OverlayContent({ playing, loopState }: Props) {
  const mode = loopState.loop?.kind ?? null
  const pendingA = loopState.pick?.a ?? null
  const [seen, setSeen] = useState({ playing, mode, pendingA })
  const [hint, setHint] = useState(true)
  const [flash, setFlash] = useState<Flash | null>(null)
  if (
    seen.playing !== playing ||
    seen.mode !== mode ||
    seen.pendingA !== pendingA
  ) {
    const now = { playing, mode, pendingA }
    setSeen(now)
    const next = flashFor(seen, now)
    if (next) setFlash({ ...next, id: (flash?.id ?? 0) + 1 })
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setHint(false), HINT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const flashId = flash?.id
  useEffect(() => {
    if (flashId === undefined) return
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [flashId])

  return (
    <>
      {hint && (
        <p
          role="status"
          className="toast-in tip fixed top-5 left-1/2 z-30 -translate-x-1/2"
        >
          Immersive mode · Z or Esc to exit
        </p>
      )}
      {flash && (
        <div
          key={flash.id}
          aria-hidden
          className="immersive-flash pointer-events-none fixed inset-0 z-30 grid place-items-center"
        >
          <div className="flex flex-col items-center gap-1.5 rounded-2xl bg-text/80 px-5 py-4 text-surface shadow-card">
            <span className="grid h-7 min-w-7 place-items-center font-mono text-lg font-bold">
              {flash.icon}
            </span>
            {flash.label && (
              <span className="font-sans text-2xs whitespace-nowrap">
                {flash.label}
              </span>
            )}
          </div>
        </div>
      )}
      <ExitButton />
    </>
  )
}

/** Fades in while the mouse moves; always shown without hover or with keyboard focus. */
function ExitButton() {
  // Mounted only on the client, once immersive mode is on.
  const [hoverable] = useState(canHover)
  const [awake, setAwake] = useState(false)

  useEffect(() => {
    if (!hoverable) return
    let timer = 0
    const wake = () => {
      setAwake(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setAwake(false), IDLE_MS)
    }
    const ac = new AbortController()
    listen(window, { mousemove: wake }, ac.signal, { passive: true })
    return () => {
      ac.abort()
      window.clearTimeout(timer)
    }
  }, [hoverable])

  return (
    <IconButton
      onClick={() => setImmersive(false)}
      aria-label="Exit immersive mode"
      aria-keyshortcuts="Z Escape"
      title="Exit immersive mode (Z / Esc)"
      className={cn(
        'fixed top-5 right-5 z-30 size-9 bg-surface/85 backdrop-blur-xs transition-[opacity,background-color,color] duration-300',
        awake || !hoverable
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100',
      )}
    >
      <FullscreenExitRegular size={18} aria-hidden />
    </IconButton>
  )
}
