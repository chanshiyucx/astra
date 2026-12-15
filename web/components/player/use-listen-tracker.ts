'use client'

import { useEffect, useEffectEvent, type RefObject } from 'react'
import { listen } from '@/lib/dom'
import { recordStretch, trackOpenStretch } from '@/lib/stats/recorder'

const COMMIT_EVERY_MS = 15_000
const JUMP_SLACK_MS = 1000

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
        recordStretch(open.lesson, open.to - open.from)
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
    const finish = () => {
      extend(lessonOf())
      end()
    }

    const ac = new AbortController()
    listen(
      audio,
      {
        playing: advance,
        timeupdate: advance,
        pause: finish,
        ended: finish,
        // The playhead has already jumped: close the stretch where it was.
        seeking: end,
        emptied: end,
      },
      ac.signal,
    )
    const untrack = trackOpenStretch(commit)
    return () => {
      ac.abort()
      untrack()
      end()
    }
  }, [audioRef])
}
