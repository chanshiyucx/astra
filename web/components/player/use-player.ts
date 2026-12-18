'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { scrollToCenter } from '@/lib/dom'
import { isImmersive, setImmersive } from '@/lib/immersive'
import {
  exitRangeLoop,
  followLoop,
  MANUAL_SCROLL_HOLD_MS,
  markLoopA,
  markLoopB,
  NO_LOOP,
  pickLoopEnd,
  setRangeLoop,
  startLoopPick,
  toggleSentenceLoop,
  type Loop,
  type LoopState,
} from '@/lib/playback'

type LoopControls = {
  toggleSentenceLoop: () => void
  /** Lets the next two sentences clicked be the ends of the A–B range. */
  pickRange: () => void
  markA: () => void
  markB: () => void
  exitRange: () => void
}

export type PlayerControls = LoopControls & {
  togglePlay: () => void
  prev: () => void
  next: () => void
}

type PlayerKeys = PlayerControls & {
  toggleFavorite: () => void
  explain?: () => void
  /** Steps out of the innermost state; false when there was nothing to leave. */
  escape: () => boolean
}

// Kept out of useLoop: React Compiler silently skips a hook with optional
// chaining inside a logical test, and every render would get new controls.
function sameSpan(a: Loop | null, b: Loop | null): boolean {
  return a?.first === b?.first && a?.last === b?.last
}

export function useLoop(
  count: number,
  onRangeChange?: (range: Loop | null) => void,
) {
  const [state, setState] = useState(NO_LOOP)
  const ref = useRef(NO_LOOP)
  const apply = (next: LoopState) => {
    if (next !== ref.current) {
      ref.current = next
      setState(next)
    }
  }
  const commit = (next: LoopState) => {
    const previous = ref.current.loop
    apply(next)
    if (previous === next.loop) return
    if (next.loop?.kind === 'range') onRangeChange?.(next.loop)
    else if (previous?.kind === 'range') onRangeChange?.(null)
  }
  return {
    state,
    // Restoration must never be reported as a user edit.
    restoreRange: (range: LoopState) => {
      const { loop, pick } = ref.current
      if (pick || loop?.kind === 'sentence') return
      if (sameSpan(loop, range.loop)) return
      apply(range)
    },
    getLoop: (): Loop | null => ref.current.loop,
    isPicking: () => ref.current.pick !== null,
    /** Returns the range once both ends are chosen. */
    pick: (i: number): Loop | null => {
      commit(pickLoopEnd(ref.current, i, count))
      const { loop } = ref.current
      return loop?.kind === 'range' ? loop : null
    },
    setRange: (first: number, last: number) =>
      commit(setRangeLoop(first, last, count)),
    clear: () => commit(NO_LOOP),
    /** Exits an active A–B range or pending pick; false when neither is active. */
    dismissRange: (): boolean => {
      if (ref.current.loop?.kind !== 'range' && !ref.current.pick) return false
      commit(exitRangeLoop(ref.current))
      return true
    },
    controls: (
      current: number | null,
      holdScroll: () => void,
    ): LoopControls => ({
      toggleSentenceLoop: () =>
        commit(toggleSentenceLoop(ref.current, current, count)),
      pickRange: () => {
        holdScroll()
        commit(startLoopPick(ref.current))
      },
      markA: () => commit(markLoopA(ref.current, current, count)),
      markB: () => commit(markLoopB(ref.current, current, count)),
      exitRange: () => commit(exitRangeLoop(ref.current)),
    }),
    follow: (i: number) => commit(followLoop(ref.current, i, count)),
  }
}

function followCentered(container: HTMLElement, el: HTMLElement) {
  const view = container.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  if (
    rect.top < view.top + view.height * 0.2 ||
    rect.bottom > view.bottom - view.height * 0.3
  ) {
    scrollToCenter(el)
  }
}

const INITIAL_CONSUMED = Symbol()

/**
 * Keeps the target found by `find` in view whenever `trigger` changes, unless
 * the reader just scrolled. While `picking`, a scroll holds until it ends, so
 * looking for the other end of a loop is never pulled back.
 */
export function useAutoScroll(
  scrollRef: RefObject<HTMLDivElement | null>,
  trigger: unknown,
  find: (container: HTMLDivElement) => HTMLElement | null,
  {
    picking,
    skipInitial = false,
    follow = followCentered,
  }: {
    picking: boolean
    skipInitial?: boolean
    follow?: typeof followCentered
  },
) {
  const manualScrollAt = useRef(0)
  const held = useRef(false)
  const initialTrigger = useRef<unknown>(trigger)
  const followTarget = useEffectEvent((container: HTMLDivElement) => {
    const el = find(container)
    if (el) follow(container, el)
  })

  useEffect(() => {
    if (!picking) held.current = false
  }, [picking])

  useEffect(() => {
    if (skipInitial && trigger === initialTrigger.current) {
      return
    }
    initialTrigger.current = INITIAL_CONSUMED
    const container = scrollRef.current
    if (
      trigger == null ||
      !container ||
      held.current ||
      Date.now() - manualScrollAt.current < MANUAL_SCROLL_HOLD_MS
    ) {
      return
    }
    followTarget(container)
  }, [scrollRef, trigger, skipInitial])

  return {
    onManualScroll: () => {
      manualScrollAt.current = Date.now()
      if (picking) held.current = true
    },
    holdScroll: () => {
      held.current = true
    },
    resetManualScroll: () => {
      manualScrollAt.current = 0
      held.current = false
    },
  }
}

// Enter opens a lesson and leaves keyboard focus on its link. Space
// should then control the player without scrolling the course list.
const PLAY_FROM_LESSON = 'nav a[aria-current="page"]'
const OWNS_KEYS =
  '#lesson-sidebar, input, select, textarea, [contenteditable], [role="slider"]'
const REPEATABLE = new Set(['ArrowLeft', 'ArrowRight'])

export function usePlayerKeys(keys: PlayerKeys) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    if (document.querySelector('dialog:modal, main[inert]')) return
    const target = e.target instanceof Element ? e.target : null
    const space = e.key === ' '
    if (
      !(space && target?.closest(PLAY_FROM_LESSON)) &&
      (target?.closest(OWNS_KEYS) || (space && target?.closest('button, a')))
    ) {
      return
    }
    const actions: Partial<Record<string, () => void>> = {
      ' ': keys.togglePlay,
      ArrowLeft: keys.prev,
      ArrowRight: keys.next,
      r: keys.toggleSentenceLoop,
      a: keys.markA,
      b: keys.markB,
      f: keys.toggleFavorite,
      e: keys.explain,
      z: () => setImmersive(!isImmersive()),
      Escape: () => {
        if (!keys.escape() && isImmersive()) setImmersive(false)
      },
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
    const action = actions[key]
    if (!action) {
      return
    }
    e.preventDefault()
    if (!e.repeat || REPEATABLE.has(key)) {
      action()
    }
  })

  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      // Leaving or hiding the reader leaves immersive mode with it.
      setImmersive(false)
    }
  }, [])
}
