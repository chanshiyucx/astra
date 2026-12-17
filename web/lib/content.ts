import 'server-only'
import { cacheLife } from 'next/cache'
import { env } from '@/env'
import {
  catalogSchema,
  lessonNumber,
  lessonSchema,
  type Catalog,
  type CatalogEntry,
  type Lesson,
  type LessonItem,
} from '@/lib/schema'

function lessonPath(dir: string, file: string): string {
  return `lessons/${encodeURIComponent(dir)}/${encodeURIComponent(file)}`
}

// Bypass the fetch cache so rebuilds pick up fresh assets.
const FETCH_TIMEOUT_MS = 10_000
const fetchOptions = (): RequestInit => ({
  cache: 'no-store',
  signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
})

function assetUrl(path: string): string {
  return `${env.ASSETS_URL.replace(/\/+$/, '')}/${path}`
}

export function audioUrl(entry: CatalogEntry, lesson: Lesson): string {
  return assetUrl(lessonPath(entry.dir, lesson.audio))
}

export async function getCatalog(): Promise<Catalog> {
  'use cache'
  cacheLife('minutes')
  const res = await fetch(assetUrl('catalog.json'), fetchOptions())
  if (!res.ok) {
    throw new Error(`catalog.json: HTTP ${res.status}`)
  }
  return catalogSchema.parse(await res.json())
}

export async function getLessonItems(): Promise<LessonItem[]> {
  const { lessons } = await getCatalog()
  return lessons.map((lesson) => ({
    id: lesson.id,
    number: lessonNumber(lesson.dir),
    title: lesson.title,
    duration: lesson.duration,
  }))
}

export async function findLesson(id: string): Promise<CatalogEntry | null> {
  const { lessons } = await getCatalog()
  return lessons.find((entry) => entry.id === id) ?? null
}

export async function getLesson(dir: string): Promise<Lesson | null> {
  'use cache'
  const path = lessonPath(dir, 'alignment.json')
  const res = await fetch(assetUrl(path), fetchOptions())
  if (res.status === 404 || res.status === 403) {
    // During a sync the catalog can list a lesson before its files arrive.
    cacheLife('minutes')
    return null
  }
  if (!res.ok) {
    throw new Error(`${path}: HTTP ${res.status}`)
  }
  cacheLife('days')
  return lessonSchema.parse(await res.json())
}
