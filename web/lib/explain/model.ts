import { z } from 'zod'
import { placeFavorites, recordKey } from '../favorites/model.ts'

/** Bumped whenever the prompt or the response schema changes meaning. */
export const EXPLAIN_PROMPT_VERSION = 1

const text = (max: number) => z.string().trim().min(1).max(max)

/** Kept in step with the response schema the model is held to. */
export const MAX_CHUNKS = 4
export const EXAMPLES_PER_CHUNK = 2

const explanationChunkSchema = z.object({
  /** Dictionary form, such as "end up doing sth". */
  phrase: text(120),
  /** The exact words in the sentence, or null when the model's copy didn't match. */
  surface: z.string().max(300).nullable(),
  meaning: text(80),
  note: z.string().max(200).nullable(),
  examples: z
    .array(z.object({ en: text(300), zh: text(300) }))
    .min(1)
    .max(3),
})

export const explanationSchema = z.object({
  translation: text(400),
  chunks: z.array(explanationChunkSchema).max(6),
  grammar: z.string().max(400).nullable(),
})

/** One explained sentence. Text lets it survive re-alignment, as favorites do. */
export const explanationEntrySchema = z.object({
  sentence: z.int().nonnegative(),
  text: z.string().max(2000),
  at: z.string(),
  model: z.string().max(100),
  prompt: z.int(),
  result: explanationSchema,
})

/** user/explanations/<lesson>.json */
export const explanationsFileSchema = z.object({
  schema: z.literal(1),
  items: z.array(explanationEntrySchema),
})

export const explainRequestSchema = z.object({
  lesson: z.string().min(1).max(200),
  sentence: z.int().nonnegative(),
  regenerate: z.boolean().optional(),
})

/** Names a stored explanation by the sentence id and text it was saved with. */
export const explainDeleteSchema = z.object({
  lesson: z.string().min(1).max(200),
  sentence: z.int().nonnegative(),
  text: z.string().max(5000),
})

export const explanationsResponseSchema = z.object({
  /** Whether new explanations can be requested; stored ones are returned either way. */
  enabled: z.boolean(),
  // The key is the current sentence id. The entry retains its original delete key.
  lessons: z.record(
    z.string(),
    z
      .array(z.tuple([z.int(), explanationEntrySchema]))
      .transform((pairs) => new Map(pairs)),
  ),
})

type ExplanationChunk = z.infer<typeof explanationChunkSchema>
export type Explanation = z.infer<typeof explanationSchema>
export type ExplanationEntry = z.infer<typeof explanationEntrySchema>
export type ExplanationsFile = z.infer<typeof explanationsFileSchema>
export type ExplanationsPayload = z.input<typeof explanationsResponseSchema>
export type ExplanationsResponse = z.infer<typeof explanationsResponseSchema>

export const NO_EXPLANATIONS: ExplanationsFile = { schema: 1, items: [] }

/** The model's reply as structured output, before cleanup. */
export const rawExplanationSchema = z.object({
  translation: z.string(),
  chunks: z.array(
    z.object({
      phrase: z.string(),
      surface: z.string().nullish(),
      meaning: z.string(),
      note: z.string().nullish(),
      examples: z.array(z.object({ en: z.string(), zh: z.string() })),
    }),
  ),
  grammar: z.string().nullish(),
})

export type RawExplanation = z.infer<typeof rawExplanationSchema>

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

// Curly and straight apostrophes are interchangeable, and both are one code unit.
function fold(value: string): string {
  return value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase()
}

const isWordChar = (ch: string | undefined) =>
  ch !== undefined && /[A-Za-z0-9]/.test(ch)

function atWordBoundary(text: string, start: number, end: number): boolean {
  return (
    (!isWordChar(text[start]) || !isWordChar(text[start - 1])) &&
    (!isWordChar(text[end - 1]) || !isWordChar(text[end]))
  )
}

/** Match only whole phrases, skipping occurrences already highlighted. */
function phraseIndex(
  text: string,
  phrase: string,
  occupied: [number, number][] = [],
): number {
  let at = text.indexOf(phrase)
  while (at !== -1) {
    const end = at + phrase.length
    if (
      atWordBoundary(text, at, end) &&
      !occupied.some(([start, stop]) => at < stop && start < end)
    ) {
      return at
    }
    at = text.indexOf(phrase, at + 1)
  }
  return -1
}

/** The words of `surface` as they appear in `sentence`, or null if they don't. */
export function findSurface(
  sentence: string,
  surface: string | null | undefined,
): string | null {
  const wanted = surface?.trim()
  if (!wanted) return null
  if (phraseIndex(sentence, wanted) !== -1) return wanted
  const at = phraseIndex(fold(sentence), fold(wanted))
  return at === -1 ? null : sentence.slice(at, at + wanted.length)
}

/** Trims, caps the counts the model can't be held to, and checks every surface against the sentence. */
export function cleanExplanation(
  raw: RawExplanation,
  sentence: string,
): Explanation {
  const chunks = raw.chunks
    .map((c) => ({
      phrase: c.phrase.trim(),
      surface: findSurface(sentence, c.surface),
      meaning: c.meaning.trim(),
      note: blankToNull(c.note),
      examples: c.examples
        .map((e) => ({ en: e.en.trim(), zh: e.zh.trim() }))
        .filter((e) => e.en && e.zh)
        .slice(0, EXAMPLES_PER_CHUNK),
    }))
    .filter((c) => c.phrase && c.meaning && c.examples.length > 0)
    .slice(0, MAX_CHUNKS)
  return explanationSchema.parse({
    translation: raw.translation.trim(),
    chunks,
    grammar: blankToNull(raw.grammar),
  })
}

type RecordId = Pick<ExplanationEntry, 'sentence' | 'text'>

/** The explanation shown at a sentence, placed the way favorites are (by id, then by text). */
export function explanationAt(
  file: ExplanationsFile,
  sentences: { id: number; text: string }[],
  id: number,
): ExplanationEntry | undefined {
  return placeFavorites(file.items, sentences).get(id)
}

/**
 * Saves an explanation, replacing any saved with the same id and text and the
 * one it `replaces` (which re-alignment may have filed under another id).
 */
export function saveExplanation(
  file: ExplanationsFile,
  entry: ExplanationEntry,
  replaces?: RecordId,
): ExplanationsFile {
  const gone = new Set([
    recordKey(entry),
    ...(replaces ? [recordKey(replaces)] : []),
  ])
  const items = [...file.items.filter((e) => !gone.has(recordKey(e))), entry]
  return { ...file, items: items.sort((a, b) => a.sentence - b.sentence) }
}

/** Drops the explanation saved with this sentence id and text, if any. */
export function removeExplanation(
  file: ExplanationsFile,
  target: RecordId,
): ExplanationsFile {
  const key = recordKey(target)
  return { ...file, items: file.items.filter((e) => recordKey(e) !== key) }
}

/** Non-overlapping [start, end) ranges of the chunks' surfaces in the sentence, in order. */
export function surfaceRanges(
  sentence: string,
  chunks: Pick<ExplanationChunk, 'surface'>[],
): [number, number][] {
  const ranges: [number, number][] = []
  for (const { surface } of chunks) {
    if (!surface) continue
    const at = phraseIndex(sentence, surface, ranges)
    if (at !== -1) {
      ranges.push([at, at + surface.length])
    }
  }
  return ranges.sort((a, b) => a[0] - b[0])
}

/**
 * Cuts [from, to) of a text at the edges of `ranges` (sorted, not overlapping):
 * pieces as [start, end, inside a range].
 */
export function splitRanges(
  from: number,
  to: number,
  ranges: readonly (readonly [number, number])[],
): [number, number, boolean][] {
  const pieces: [number, number, boolean][] = []
  let cursor = from
  for (const [start, end] of ranges) {
    if (end <= cursor || start >= to) continue
    if (start > cursor) pieces.push([cursor, start, false])
    const stop = Math.min(end, to)
    pieces.push([Math.max(start, cursor), stop, true])
    cursor = stop
  }
  if (cursor < to) pieces.push([cursor, to, false])
  return pieces
}
