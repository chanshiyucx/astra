'use client'

import { useEffect } from 'react'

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

    // Gesture events fire only for pinches, so scrolling never waits on JS.
    document.addEventListener('gesturestart', block, { passive: false })
    document.addEventListener('gesturechange', block, { passive: false })
    return () => {
      document.removeEventListener('gesturestart', block)
      document.removeEventListener('gesturechange', block)
    }
  }, [])

  return null
}
