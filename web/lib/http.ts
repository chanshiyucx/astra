import 'server-only'
import { NextResponse } from 'next/server'
import type { z } from 'zod'
import type { ApiCode } from '@/lib/api-codes'

/** A result, or the response a route should send instead. */
export type OrResponse<T> =
  | (T & { error?: undefined })
  | ({ [K in keyof T]?: undefined } & { error: NextResponse })

export function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export function apiError(status: number, error: string, code?: ApiCode) {
  return jsonNoStore(code ? { error, code } : { error }, status)
}

export function badRequest(code?: ApiCode) {
  return apiError(400, 'bad request', code)
}

/** Concurrent writers kept winning until commitWithRetry gave up. */
export function conflict(what: string) {
  return apiError(409, `${what} kept changing, try again`)
}

/**
 * Parses a JSON body against `schema`. `invalidCode` marks well-formed JSON the
 * schema rejects, so a client can tell a bad payload from a garbled request.
 */
export async function readJson<S extends z.ZodType>(
  request: Request,
  schema: S,
  invalidCode?: ApiCode,
): Promise<OrResponse<{ data: z.output<S> }>> {
  const body: unknown = await request.json().catch(() => undefined)
  if (body === undefined) return { error: badRequest() }
  const parsed = schema.safeParse(body)
  return parsed.success
    ? { data: parsed.data }
    : { error: badRequest(invalidCode) }
}
