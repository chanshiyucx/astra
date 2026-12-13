const MAX_WAIT_MS = 5000

/** Milliseconds before the second Gemini attempt, or null to stop. */
export function geminiRetryDelay(
  status: number,
  retryAfter: string | null,
  now = Date.now(),
): number | null {
  if (status !== 429) return status >= 500 ? 0 : null
  const value = retryAfter?.trim()
  if (!value) return 1000

  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Math.max(0, Date.parse(value) - now)
  if (Number.isNaN(delay)) return 1000
  // Never shorten the wait requested by the upstream service.
  return delay <= MAX_WAIT_MS ? delay : null
}
