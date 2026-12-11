'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useProgress, useProgressLoaded } from '@/lib/progress'

/** On the home page: open the lesson last read, if it is still in the catalog. */
export function ResumeLesson({ lessons }: { lessons: string[] }) {
  const router = useRouter()
  const loaded = useProgressLoaded()
  const lesson = useProgress((s) => s.lesson)

  useEffect(() => {
    if (loaded && lesson && lessons.includes(lesson)) {
      router.replace(`/lessons/${lesson}` as Route)
    }
  }, [loaded, lesson, lessons, router])

  return null
}
