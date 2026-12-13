'use client'

import {
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { listen } from '@/lib/dom'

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
      listen(
        audio,
        { play: onChange, pause: onChange, ended: onChange, emptied: onChange },
        ac.signal,
      )
      return () => ac.abort()
    },
    () => audioRef.current !== null && !audioRef.current.paused,
    () => false,
  )
}

/** Tracks a single pending loadedmetadata seek and aborts it on replacement or unmount. */
export function useMetadataSeek() {
  const controllerRef = useRef<AbortController | null>(null)

  const cancel = () => {
    controllerRef.current?.abort()
    controllerRef.current = null
  }

  useEffect(
    () => () => {
      controllerRef.current?.abort()
      controllerRef.current = null
    },
    [],
  )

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

/** Calls `onTick` every frame while playing, and once on every other playhead change. */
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
    const running = () => !audio.paused && !audio.ended
    const step = () => {
      frame = 0
      tick(audio, false)
      if (running()) {
        frame = requestAnimationFrame(step)
      }
    }
    const start = () => {
      tick(audio, false)
      if (frame === 0 && running()) {
        frame = requestAnimationFrame(step)
      }
    }
    const stop = (event: Event) => {
      cancelAnimationFrame(frame)
      frame = 0
      tick(audio, event.type === 'ended')
    }
    const once = () => tick(audio, false)

    const ac = new AbortController()
    listen(
      audio,
      {
        play: start,
        playing: start,
        pause: stop,
        ended: stop,
        emptied: stop,
        seeked: once,
        timeupdate: once,
        loadedmetadata: once,
      },
      ac.signal,
    )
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
