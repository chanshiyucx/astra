import { z } from 'zod'
import { localSnapshot } from '../snapshot.ts'
import { localKeys, readLocal, writeLocal } from '../storage.ts'
import { batchSchema, isEmpty, statsDataSchema } from './model.ts'

const TAB_QUEUE_KEY = /^astra\.stats:[0-9a-f-]{36}$/
const REJECTED_KEY = 'astra.stats.rejected'
const MAX_BATCHES = 3
const MAX_JSON_LENGTH = 128 * 1024

// Live queue only; rejected batches stay separate so malformed diagnostics never block restore.
const queueSchema = z.object({
  outbox: batchSchema.nullable(),
  inherited: z.array(batchSchema),
  pending: statsDataSchema,
})

export type Queue = z.infer<typeof queueSchema>

const ownQueue = localSnapshot(1, queueSchema, { evictOnQuota: REJECTED_KEY })
// Separate, so a queue this version cannot read never blocks saving its own.
const otherQueues = localSnapshot(1, queueSchema)

const queueKey = (tab: string) => `astra.stats:${tab}`

export function saveQueue(tab: string, queue: Queue): void {
  const key = queueKey(tab)
  if (!queue.outbox && !queue.inherited.length && isEmpty(queue.pending)) {
    ownQueue.removeItem(key)
  } else {
    ownQueue.setItem(key, { state: queue, version: 1 })
  }
}

/**
 * Marks this tab's queue as in use until the page goes away. The browser
 * releases the lock even after a crash. False when locks are unavailable.
 */
export async function holdQueue(tab: string): Promise<boolean> {
  try {
    await new Promise<void>((resolve, reject) => {
      navigator.locks
        .request(queueKey(tab), () => {
          resolve()
          return new Promise(() => {})
        })
        .catch(reject)
    })
    return true
  } catch {
    return false
  }
}

/** Hands over the queues of closed tabs, skipping those still in use. */
export async function takeClosedQueues(
  adopt: (queue: Queue) => void,
): Promise<void> {
  for (const key of localKeys().filter((name) => TAB_QUEUE_KEY.test(name))) {
    await navigator.locks.request(key, { ifAvailable: true }, (lock) => {
      const queue = lock && otherQueues.getItem(key)?.state
      if (!queue) return
      // Remove before saving the copy, so it also fits when storage is full.
      otherQueues.removeItem(key)
      adopt(queue)
    })
  }
}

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
