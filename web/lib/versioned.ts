/** A document read with its version, so a write can fail if someone else wrote in between. */
export type Versioned<T> = { value: T; version: string | null }

export type VersionedStore<T> = {
  read(): Promise<Versioned<T>>
  /** Returns false without writing if `version` is stale. */
  write(value: T, version: string | null): Promise<boolean>
}

export type RetryOptions = {
  attempts?: number
  wait?: (attempt: number) => Promise<void>
}

const DEFAULT_ATTEMPTS = 5
const DEFAULT_RETRY_DELAY_MS = 150

const defaultWait = (attempt: number) =>
  new Promise<void>((resolve) =>
    setTimeout(resolve, Math.random() * DEFAULT_RETRY_DELAY_MS * attempt),
  )

/** Read, change and conditionally write back; returns null if writes kept conflicting. */
export async function commitWithRetry<T>(
  store: VersionedStore<T>,
  change: (current: T) => T,
  options?: RetryOptions,
): Promise<T | null> {
  const attempts = options?.attempts ?? DEFAULT_ATTEMPTS
  const wait = options?.wait ?? defaultWait

  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      await wait(i)
    }
    const { value, version } = await store.read()
    const next = change(value)
    if (await store.write(next, version)) {
      return next
    }
  }
  return null
}
