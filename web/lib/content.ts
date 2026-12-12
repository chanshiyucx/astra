import 'server-only'
import { cacheLife } from 'next/cache'
import { env } from '@/env'
import {
  catalogSchema,
  lessonSchema,
  type Catalog,
  type CatalogEntry,
  type Lesson,
} from '@/lib/schema'

function lessonPath(dir: string, file: string): string {
  return `lessons/${encodeURIComponent(dir)}/${encodeURIComponent(file)}`
}

// Bypass the fetch cache so rebuilds pick up fresh assets.
const NO_FETCH_CACHE: RequestInit = { cache: 'no-store' }

export function assetUrl(path: string): string {
  return `${env.ASSETS_URL.replace(/\/+$/, '')}/${path}`
}

export function audioUrl(entry: CatalogEntry, lesson: Lesson): string {
  return assetUrl(lessonPath(entry.dir, lesson.audio))
}

export async function getCatalog(): Promise<Catalog> {
  'use cache'
  cacheLife('minutes')
  const res = await fetch(assetUrl('catalog.json'), NO_FETCH_CACHE)
  if (!res.ok) {
    throw new Error(`catalog.json: HTTP ${res.status}`)
  }
  return catalogSchema.parse(await res.json())
}

export async function findLesson(id: string): Promise<CatalogEntry | null> {
  const { lessons } = await getCatalog()
  return lessons.find((entry) => entry.id === id) ?? null
}

export async function getLesson(dir: string): Promise<Lesson | null> {
  'use cache'
  cacheLife('days')
  const path = lessonPath(dir, 'alignment.json')
  const res = await fetch(assetUrl(path), NO_FETCH_CACHE)
  if (res.status === 404 || res.status === 403) {
    return null
  }
  if (!res.ok) {
    throw new Error(`${path}: HTTP ${res.status}`)
  }
  return lessonSchema.parse(await res.json())
}
