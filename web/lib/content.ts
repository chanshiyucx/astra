import 'server-only'
import { cacheLife } from 'next/cache'
import { z } from 'zod'
import { env } from '@/env'

/** Lesson files live outside the app: pipeline/library/, synced to R2 in production. */

/**
 * The files are written by the pipeline and read over the network, so they are checked against these
 * schemas: a mismatch fails loudly here instead of rendering a broken page. `schema` is the interface
 * version shared with the pipeline (docs/web.md).
 */
const SCHEMA_VERSION = 1

const wordSchema = z.object({
  text: z.string(),
  /** Offsets into the sentence text. */
  charStart: z.int().nonnegative(),
  charEnd: z.int().nonnegative(),
  /** Milliseconds; null for words that are not spoken, such as "[start of story]" or words the speaker skipped. */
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
  /** Stage directions such as "[start of story]". */
  marker: z.boolean(),
  sentenceIds: z.array(z.int()),
})

const lessonSchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  /** The lesson's directory name. */
  id: z.string(),
  audio: z.string(),
  duration: z.number(),
  paragraphs: z.array(paragraphSchema),
  sentences: z.array(sentenceSchema),
})

const catalogEntrySchema = z.object({
  /** URL slug, e.g. "0016-attending-an-exs-wedding". */
  id: z.string(),
  /** Directory name, which is also the lesson's path in R2, e.g. "0016-Attending an Ex’s Wedding". */
  dir: z.string(),
  /** Display title, exactly as written in the directory name, e.g. "Attending an Ex’s Wedding". */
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

/** The leading number of a lesson directory name ("0016-Attending an Ex’s Wedding" -> "0016"). */
export function lessonNumber(dir: string): string | null {
  return /^\d+/.exec(dir)?.[0] ?? null
}

/** Directory names may contain spaces and symbols such as "’", so every path segment is encoded. */
function lessonPath(dir: string, file: string): string {
  return `lessons/${encodeURIComponent(dir)}/${encodeURIComponent(file)}`
}

/**
 * Caching is left to the "use cache" functions below. A fetch inside them would otherwise also land in
 * Next's fetch cache, which persists in .next/cache across builds (Vercel keeps it too), so a rebuild
 * after updating R2 could still render the old catalog.
 */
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

/** The catalog entry for a URL slug. */
export async function findLesson(id: string): Promise<CatalogEntry | null> {
  const { lessons } = await getCatalog()
  return lessons.find((entry) => entry.id === id) ?? null
}

/** Only call with a `dir` from the catalog. */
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
