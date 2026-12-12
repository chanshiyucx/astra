import { z } from 'zod'

export const SCHEMA_VERSION = 1

export const wordSchema = z.object({
  text: z.string(),
  charStart: z.int().nonnegative(),
  charEnd: z.int().nonnegative(),
  start: z.number().nullable(),
  end: z.number().nullable(),
  spell: z.boolean().optional(),
})

export const sentenceSchema = z.object({
  id: z.int(),
  paragraphId: z.int(),
  start: z.number().nullable(),
  end: z.number().nullable(),
  text: z.string(),
  words: z.array(wordSchema),
})

export const paragraphSchema = z.object({
  id: z.int(),
  marker: z.boolean(),
  sentenceIds: z.array(z.int()),
})

export const lessonSchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  id: z.string(),
  audio: z.string(),
  duration: z.number(),
  paragraphs: z.array(paragraphSchema),
  sentences: z.array(sentenceSchema),
})

export const catalogEntrySchema = z.object({
  id: z.string(),
  dir: z.string(),
  title: z.string(),
  duration: z.number(),
  sentences: z.int(),
})

export const catalogSchema = z.object({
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
