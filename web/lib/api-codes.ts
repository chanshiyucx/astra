/** The `code` an API error body carries, for clients that act on the reason. */
export const ApiCode = {
  NotConfigured: 'NOT_CONFIGURED',
  ExplainOff: 'EXPLAIN_OFF',
  InvalidStatsDelta: 'INVALID_STATS_DELTA',
} as const

export type ApiCode = (typeof ApiCode)[keyof typeof ApiCode]
