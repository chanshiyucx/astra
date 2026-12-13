'use client'

import { useEffect } from 'react'
import { listen } from '@/lib/dom'

// Safari tabs ignore user-scalable=no, so pinch zoom is blocked here.
// Double-tap zoom is handled by touch-action in base.css.
export function TouchGestures() {
  useEffect(() => {
    if (!CSS.supports('-webkit-touch-callout', 'none')) return

    // Once zoomed in, let the pinch through so the page can be zoomed back out.
    const block = (event: Event) => {
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01
      if (!zoomed && event.cancelable) event.preventDefault()
    }

    const ac = new AbortController()
    // Gesture events fire only for pinches, so scrolling never waits on JS.
    listen(document, { gesturestart: block, gesturechange: block }, ac.signal, {
      passive: false,
    })
    return () => ac.abort()
  }, [])

  return null
}
