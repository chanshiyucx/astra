import 'server-only'
import { cacheLife } from 'next/cache'
import { z } from 'zod'
import { env } from '@/env'

const SCHEMA_VERSION = 1

const wordSchema = z.object({
  text: z.string(),
  charStart: z.int().nonnegative(),
  charEnd: z.int().nonnegative(),
  start: z.number().nullable(),
  end: z.number().nullable(),
  spell: z.boolean().optional(),
})

const sentenceSchema = z.object({
  id: z.int(),
  paragraphId: z.int(),
  start: z.number().nullable(),
  end: z.number().nullable(),
  text: z.string(),
  words: z.array(wordSchema),
})

const paragraphSchema = z.object({
  id: z.int(),
  marker: z.boolean(),
  sentenceIds: z.array(z.int()),
})

const lessonSchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  id: z.string(),
  audio: z.string(),
  duration: z.number(),
  paragraphs: z.array(paragraphSchema),
  sentences: z.array(sentenceSchema),
})

const catalogEntrySchema = z.object({
  id: z.string(),
  dir: z.string(),
  title: z.string(),
  duration: z.number(),
  sentences: z.int(),
})

const catalogSchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  lessons: z.array(catalogEntrySchema),
})

export type Word = z.infer<typeof wordSchema>
export type Sentence = z.infer<typeof sentenceSchema>
export type Paragraph = z.infer<typeof paragraphSchema>
export type Lesson = z.infer<typeof lessonSchema>
export type CatalogEntry = z.infer<typeof catalogEntrySchema>
export type Catalog = z.infer<typeof catalogSchema>

export function lessonNumber(dir: string): string | null {
  return /^\d+/.exec(dir)?.[0] ?? null
}

function lessonPath(dir: string, file: string): string {
  return `lessons/${encodeURIComponent(dir)}/${encodeURIComponent(file)}`
}

// Keep fetch out of Next's cross-build fetch cache; caching is handled by "use cache" below.
const NO_FETCH_CACHE: RequestInit = { cache: 'no-store' }

export function assetUrl(path: string): string {
  return `${env.ASSETS_URL.replace(/\/+$/, '')}/${path}`
}

export function audioUrl(entry: CatalogEntry, lesson: Lesson): string {
  return assetUrl(lessonPath(entry.dir, lesson.audio))
}

export async function getCatalog(): Promise<Catalog> {
  'use cache'
  cacheLife('hours')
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
