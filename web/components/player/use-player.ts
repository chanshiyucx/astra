'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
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

/** Starts playback and ignores expected browser interruptions (rapid seeks, autoplay blocks). */
export function playAudio(audio: HTMLAudioElement): void {
  audio.play().catch((error: unknown) => {
    if (
      error instanceof DOMException &&
      (error.name === 'AbortError' || error.name === 'NotAllowedError')
    ) {
      return
    }
    console.error(error)
  })
}

export function usePlaying(audioRef: RefObject<HTMLAudioElement | null>) {
  return useSyncExternalStore(
    (onChange) => {
      const audio = audioRef.current
      if (!audio) {
        return () => {}
      }
      const ac = new AbortController()
      for (const ev of ['play', 'pause', 'ended', 'emptied']) {
        audio.addEventListener(ev, onChange, { signal: ac.signal })
      }
      return () => ac.abort()
    },
    () => audioRef.current !== null && !audioRef.current.paused,
    () => false,
  )
}

/** Tracks a single pending loadedmetadata seek and aborts it on replacement or unmount. */
export function useMetadataSeek() {
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [])

  const cancel = () => {
    controllerRef.current?.abort()
    controllerRef.current = null
  }

  const schedule = (audio: HTMLAudioElement, onReady: () => void) => {
    cancel()
    const controller = new AbortController()
    controllerRef.current = controller
    audio.addEventListener(
      'loadedmetadata',
      () => {
        if (controllerRef.current === controller) {
          controllerRef.current = null
        }
        onReady()
      },
      { once: true, signal: controller.signal },
    )
  }

  return { cancel, schedule }
}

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
    clear: () => commit(NO_LOOP),
    exitRange: () => commit(exitRangeLoop(ref.current)),
    follow: (i: number) => commit(followLoop(ref.current, i, count)),
  }
}

export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'instant'
    : 'smooth'
}

export function useAutoScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  trigger: unknown,
  find: (container: HTMLDivElement) => HTMLElement | null,
  skipInitial = false,
) {
  const manualScrollAt = useRef(0)
  const initialTrigger = useRef(trigger)
  const findTarget = useEffectEvent(find)

  useEffect(() => {
    if (skipInitial && trigger === initialTrigger.current) {
      return
    }
    const container = scrollRef.current
    if (
      trigger === null ||
      trigger === undefined ||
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
      el.scrollIntoView({
        block: 'center',
        behavior: scrollBehavior(),
      })
    }
  }, [scrollRef, trigger, skipInitial])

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
  explain?: () => void
}

export function usePlayerKeys(keys: PlayerKeys) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    if (document.querySelector('dialog:modal, main[inert]')) return
    const target = e.target instanceof Element ? e.target : null
    // Enter opens a lesson and leaves keyboard focus on its link. Space
    // should then control the player without scrolling the course list.
    const playFromLesson =
      e.key === ' ' && target?.closest('nav a[aria-current="page"]')
    if (
      !playFromLesson &&
      (target?.closest(
        '#lesson-sidebar, input, select, textarea, [contenteditable], [role="slider"]',
      ) ||
        (e.key === ' ' && target?.closest('button, a')))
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
      ...(keys.explain && { e: keys.explain }),
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
    const action = actions[key]
    if (action) {
      e.preventDefault()
      // Only allow key repeat for stepping across sentences, not toggling playback or favorites.
      if (e.repeat && key !== 'ArrowLeft' && key !== 'ArrowRight') {
        return
      }
      action()
    }
  })

  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
