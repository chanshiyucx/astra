'use client'

import { useEffect, useEffectEvent, type RefObject } from 'react'
import { recordStretch, trackOpenStretch } from '@/lib/stats/recorder'

const COMMIT_EVERY_MS = 15_000
const JUMP_SLACK_MS = 1000

/** Records continuous audio playback in lesson time; seeks, loops, and jumps split stretches. */
export function useListenTracker(
  audioRef: RefObject<HTMLAudioElement | null>,
  currentLesson: () => string | null,
) {
  const lessonOf = useEffectEvent(currentLesson)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    let open: {
      lesson: string
      from: number
      to: number
      duration: number
      seenAt: number
    } | null = null

    const currentDuration = () =>
      Number.isFinite(audio.duration) ? audio.duration * 1000 : 0

    const commit = () => {
      if (open && open.to > open.from) {
        recordStretch(
          open.lesson,
          [open.from, open.to],
          currentDuration() || open.duration,
        )
        open.from = open.to
      }
    }
    const end = () => {
      commit()
      open = null
    }
    const extend = (lesson: string | null) => {
      const ms = audio.currentTime * 1000
      const now = performance.now()
      if (
        !open ||
        open.lesson !== lesson ||
        ms < open.to ||
        ms - open.to > (now - open.seenAt) * audio.playbackRate + JUMP_SLACK_MS
      ) {
        return false
      }
      open.to = ms
      open.duration = currentDuration() || open.duration
      open.seenAt = now
      return true
    }
    const advance = () => {
      const lesson = lessonOf()
      if (audio.paused || audio.seeking || !lesson) {
        end()
        return
      }
      if (!extend(lesson)) {
        end()
        open = {
          lesson,
          from: audio.currentTime * 1000,
          to: audio.currentTime * 1000,
          duration: currentDuration(),
          seenAt: performance.now(),
        }
      } else if (open && open.to - open.from >= COMMIT_EVERY_MS) {
        commit()
      }
    }
    // The playhead has already jumped when these fire: close the stretch where it was.
    const cut = () => {
      end()
    }
    const finish = () => {
      extend(lessonOf())
      end()
    }

    const listeners = {
      playing: advance,
      timeupdate: advance,
      pause: finish,
      ended: finish,
      seeking: cut,
      emptied: cut,
    }
    const ac = new AbortController()
    for (const [name, listener] of Object.entries(listeners)) {
      audio.addEventListener(name, listener, { signal: ac.signal })
    }
    const untrack = trackOpenStretch(commit)
    return () => {
      ac.abort()
      untrack()
      end()
    }
  }, [audioRef])
}
