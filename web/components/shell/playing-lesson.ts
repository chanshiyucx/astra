'use client'

import { useEffect } from 'react'
import { createStore, useStore } from 'zustand'

const playingLessonStore = createStore<{ id: string | null }>(() => ({
  id: null,
}))

export function usePlayingLessonId(): string | null {
  return useStore(playingLessonStore, (s) => s.id)
}

export function usePlayingLesson(lessonId: string | null) {
  useEffect(() => {
    if (!lessonId) return
    playingLessonStore.setState({ id: lessonId })
    return () => {
      if (playingLessonStore.getState().id === lessonId) {
        playingLessonStore.setState({ id: null })
      }
    }
  }, [lessonId])
}
