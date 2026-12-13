import { z } from 'zod'
import { localSnapshot, readLocal, writeLocal } from '../storage.ts'
import { batchSchema, intervalSchema, statsDataSchema } from './model.ts'

const REJECTED_KEY = 'astra.stats.rejected'
const MAX_BATCHES = 3
const MAX_JSON_LENGTH = 128 * 1024

// Live queue only; rejected batches stay separate so malformed diagnostics never block restore.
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
    const parsed: unknown = JSON.parse(readLocal(REJECTED_KEY) ?? '[]')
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
    // When storage runs out, the main snapshot frees this key first.
    if (json.length <= MAX_JSON_LENGTH) writeLocal(REJECTED_KEY, json)
  } catch {
    // Diagnostics must never interrupt the upload that rejected them.
  }
  return kept
}
