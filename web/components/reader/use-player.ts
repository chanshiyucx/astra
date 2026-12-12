'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from 'react'
import {
  exitRangeLoop,
  followLoop,
  MANUAL_SCROLL_HOLD_MS,
  markLoopA,
  markLoopB,
  NO_LOOP,
  setRangeLoop,
  toggleSentenceLoop,
  type Loop,
  type LoopState,
} from '@/lib/playback'

export function useAudioClock(
  audioRef: RefObject<HTMLAudioElement | null>,
  onTick: (audio: HTMLAudioElement, ended: boolean) => void,
) {
  const tick = useEffectEvent(onTick)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    let frame = 0
    const step = () => {
      frame = 0
      tick(audio, false)
      if (!audio.paused && !audio.ended) {
        frame = requestAnimationFrame(step)
      }
    }
    const start = () => {
      tick(audio, false)
      if (frame === 0 && !audio.paused && !audio.ended) {
        frame = requestAnimationFrame(step)
      }
    }
    const stop = (event: Event) => {
      cancelAnimationFrame(frame)
      frame = 0
      tick(audio, event.type === 'ended')
    }
    const once = () => tick(audio, false)
    const listeners = {
      play: start,
      playing: start,
      pause: stop,
      ended: stop,
      emptied: stop,
      seeked: once,
      timeupdate: once,
      loadedmetadata: once,
    }
    const ac = new AbortController()
    for (const [name, listener] of Object.entries(listeners)) {
      audio.addEventListener(name, listener, { signal: ac.signal })
    }
    // Resync after Next.js reveals the route.
    queueMicrotask(() => {
      if (!ac.signal.aborted) {
        start()
      }
    })
    return () => {
      ac.abort()
      cancelAnimationFrame(frame)
      audio.pause()
    }
  }, [audioRef])
}

export function useLoop(count: number) {
  const [state, setState] = useState(NO_LOOP)
  const ref = useRef(NO_LOOP)
  const commit = (next: LoopState) => {
    if (next !== ref.current) {
      ref.current = next
      setState(next)
    }
  }
  return {
    state,
    getLoop: (): Loop | null => ref.current.loop,
    toggleSentence: (i: number | null) =>
      commit(toggleSentenceLoop(ref.current, i, count)),
    markA: (i: number | null) => commit(markLoopA(ref.current, i, count)),
    markB: (i: number | null) => commit(markLoopB(ref.current, i, count)),
    setRange: (first: number, last: number) =>
      commit(setRangeLoop(first, last, count)),
    exitRange: () => commit(exitRangeLoop(ref.current)),
    follow: (i: number) => commit(followLoop(ref.current, i, count)),
  }
}

export function useAutoScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  trigger: unknown,
  find: (container: HTMLDivElement) => HTMLElement | null,
) {
  const manualScrollAt = useRef(0)
  const findTarget = useEffectEvent(find)

  useEffect(() => {
    const container = scrollRef.current
    if (
      trigger == null ||
      !container ||
      Date.now() - manualScrollAt.current < MANUAL_SCROLL_HOLD_MS
    ) {
      return
    }
    const el = findTarget(container)
    if (!el) {
      return
    }
    const view = container.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    if (
      rect.top < view.top + view.height * 0.2 ||
      rect.bottom > view.bottom - view.height * 0.3
    ) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [scrollRef, trigger])

  return {
    onManualScroll: () => {
      manualScrollAt.current = Date.now()
    },
    resetManualScroll: () => {
      manualScrollAt.current = 0
    },
  }
}

export type PlayerKeys = {
  togglePlay: () => void
  prev: () => void
  next: () => void
  toggleSentenceLoop: () => void
  markA: () => void
  markB: () => void
  toggleFavorite: () => void
  exitRange: () => void
}

export function usePlayerKeys(keys: PlayerKeys) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    if (
      (e.target instanceof Element &&
        e.target.closest(
          'input, select, textarea, button, a, [contenteditable], [role="slider"]',
        )) ||
      document.querySelector('dialog:modal')
    ) {
      return
    }
    const actions: Record<string, () => void> = {
      ' ': keys.togglePlay,
      ArrowLeft: keys.prev,
      ArrowRight: keys.next,
      r: keys.toggleSentenceLoop,
      a: keys.markA,
      b: keys.markB,
      f: keys.toggleFavorite,
      Escape: keys.exitRange,
    }
    const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (action) {
      e.preventDefault()
      action()
    }
  })

  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
