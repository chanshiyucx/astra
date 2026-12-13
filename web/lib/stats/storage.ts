import { z } from 'zod'
import { localSnapshot } from '../storage.ts'
import { batchSchema, intervalSchema, statsDataSchema } from './model.ts'

const REJECTED_KEY = 'astra.stats.rejected'
const MAX_BATCHES = 3
const MAX_JSON_LENGTH = 128 * 1024

/**
 * The live queue only. Rejected batches may break the shared schema, so they
 * stay under their own key and never decide whether this snapshot restores.
 */
export const statsStorage = localSnapshot(
  1,
  z.object({
    outbox: batchSchema.nullable(),
    pending: statsDataSchema,
    passes: z.record(z.string(), z.array(intervalSchema)),
  }),
  { evictOnQuota: REJECTED_KEY },
)

export function readRejected(): unknown[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(REJECTED_KEY) ?? '[]',
    )
    return Array.isArray(parsed) ? parsed.slice(-MAX_BATCHES) : []
  } catch {
    return []
  }
}

/** Keeps the latest few for diagnosis; they stay in memory if storage is full. */
export function saveRejected(entries: unknown[]): unknown[] {
  const kept = entries.slice(-MAX_BATCHES)
  try {
    const json = JSON.stringify(kept)
    if (json.length <= MAX_JSON_LENGTH) localStorage.setItem(REJECTED_KEY, json)
  } catch {
    // The main snapshot frees this key first when storage runs out.
  }
  return kept
}
