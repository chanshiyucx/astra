'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useProgress, useProgressLoaded } from '@/lib/progress/local'

export function ResumeLesson({ lessons }: { lessons: string[] }) {
  const router = useRouter()
  const loaded = useProgressLoaded()
  const lesson = useProgress((s) => s.lesson?.id ?? null)

  useEffect(() => {
    if (loaded && lesson && lessons.includes(lesson)) {
      router.replace(`/lessons/${lesson}` as Route)
    }
  }, [loaded, lesson, lessons, router])

  return null
}
