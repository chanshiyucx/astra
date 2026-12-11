'use client'

import { useEffect, useRef } from 'react'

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
  // The latest handlers, without re-adding the listener on every render.
  const ref = useRef(keys)
  useEffect(() => {
    ref.current = keys
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      // Leave keys to focused controls (Space on a button, arrows on the slider).
      if (
        e.target instanceof Element &&
        e.target.closest(
          'input, select, textarea, button, a, [contenteditable]',
        )
      ) {
        return
      }
      const k = ref.current
      const actions: Record<string, () => void> = {
        ' ': k.togglePlay,
        ArrowLeft: k.prev,
        ArrowRight: k.next,
        r: k.toggleSentenceLoop,
        a: k.markA,
        b: k.markB,
        f: k.toggleFavorite,
        Escape: k.exitRange,
      }
      const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (action) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
