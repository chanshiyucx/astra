'use client'

import { createContext, use, type ReactNode } from 'react'
import type { LessonItem } from '@/lib/schema'

const Catalog = createContext<Promise<LessonItem[]> | null>(null)

export function CatalogProvider({
  lessons,
  children,
}: {
  lessons: Promise<LessonItem[]>
  children: ReactNode
}) {
  return <Catalog value={lessons}>{children}</Catalog>
}

export function useCatalog() {
  const lessons = use(Catalog)
  if (!lessons) throw new Error('Missing CatalogProvider')
  return use(lessons)
}
