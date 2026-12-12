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

/**
 * Calls `onTick` with the audio every frame while it plays (`timeupdate` fires only ~4 times a
 * second, too coarse for words), and once on each seek, load and stop; nothing runs while paused.
 * Returns a function that ticks now, for a jump made while paused.
 */
export function useAudioClock(
  audioRef: RefObject<HTMLAudioElement | null>,
  onTick: (audio: HTMLAudioElement) => void,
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
      tick(audio)
      if (!audio.paused && !audio.ended) {
        frame = requestAnimationFrame(step)
      }
    }
    const start = () => {
      tick(audio)
      if (frame === 0 && !audio.paused) {
        frame = requestAnimationFrame(step)
      }
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
      tick(audio)
    }
    const once = () => tick(audio)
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
    // Read it now too: while the page was hidden (Next keeps it mounted) nobody was listening.
    queueMicrotask(() => {
      if (!ac.signal.aborted) {
        start()
      }
    })
    return () => {
      ac.abort()
      cancelAnimationFrame(frame)
      // Next keeps a page it leaves mounted, hidden (for going back): stop the sound when it does.
      audio.pause()
    }
  }, [audioRef])

  return () => {
    if (audioRef.current) {
      onTick(audioRef.current)
    }
  }
}

/** The loop over `count` sentences (lib/playback.ts), mirrored in a ref for the audio clock. */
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
    /** The loop as it is now, for the audio clock and callbacks that outlive a render. */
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

/**
 * Keeps the element `find` picks in the comfortable middle of `scrollRef` whenever `trigger`
 * changes, except for a while after the reader scrolls by hand.
 */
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
    /** For the container's wheel and touch events. */
    onManualScroll: () => {
      manualScrollAt.current = Date.now()
    },
    /** A jump the reader asked for: follow the audio again at once. */
    resetManualScroll: () => {
      manualScrollAt.current = 0
    },
  }
}

/** The player's shortcuts: Space, ← →, R, A, B, F and Esc, by key. */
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

/** Listens on the window; keys pressed in a control or a text field are left to it. */
export function usePlayerKeys(keys: PlayerKeys) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    // Leave keys to focused controls (Space on a button, arrows on the slider), and to a
    // modal dialog over the page.
    if (
      (e.target instanceof Element &&
        e.target.closest(
          'input, select, textarea, button, a, [contenteditable]',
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
