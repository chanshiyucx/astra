'use client'

import { useEffect, useEffectEvent, type RefObject } from 'react'
import { recordStretch, trackOpenStretch } from '@/lib/stats/recorder'

/** A stretch is committed at least this often, so long sessions show up while still playing. */
const COMMIT_EVERY_MS = 15_000
/** Allowance for timer jitter when telling playback from a jump. */
const JUMP_SLACK_MS = 1000

/**
 * Records the audio actually played, in lesson time. Seeks, loops and jumps
 * between sentences end a stretch, so only continuous playback counts.
 */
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
      seenAt: number
    } | null = null

    const commit = () => {
      if (open && open.to > open.from) {
        recordStretch(open.lesson, [open.from, open.to], audio.duration * 1000)
        open.from = open.to
      }
    }
    const end = () => {
      commit()
      open = null
    }
    /** Moves the stretch to the playhead if it got there by playing, not by a jump. */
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
