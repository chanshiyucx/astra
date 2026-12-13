import { z } from 'zod'
import { expireSession, getSession } from './access.ts'
import { ApiCode } from './api-codes.ts'

export class HttpError extends Error {
  readonly url: string
  readonly status: number
  readonly code?: string

  constructor(url: string, status: number, code?: string) {
    super(`${url}: HTTP ${status}`)
    this.url = url
    this.status = status
    this.code = code
  }
}

/** An HttpError with this status and, when given, this code. */
export function isHttpError(
  error: unknown,
  status: number,
  code?: ApiCode,
): error is HttpError {
  return (
    error instanceof HttpError &&
    error.status === status &&
    (code === undefined || error.code === code)
  )
}

export function isUnauthorized(error: unknown): boolean {
  return isHttpError(error, 401)
}

export function isNotConfigured(error: unknown): boolean {
  return isHttpError(error, 503, ApiCode.NotConfigured)
}

// A proxy can return the same HTTP status without our application's body.
const errorBodySchema = z.object({ code: z.string() })

export type ApiInit = Omit<RequestInit, 'body'> & {
  /** Sent as the bearer token instead of the session's. */
  token?: string
  /** Sent as the JSON request body. */
  json?: unknown
}

export async function callApi(
  url: string,
  { token, json, ...init }: ApiInit = {},
): Promise<unknown> {
  const headers = new Headers(init.headers)
  const authorized = token !== undefined || headers.has('Authorization')
  const session = authorized ? null : getSession()
  const bearer = token ?? session?.token
  if (bearer && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${bearer}`)
  }
  const body = json === undefined ? undefined : JSON.stringify(json)
  if (body !== undefined) headers.set('Content-Type', 'application/json')

  const res = await fetch(url, { ...init, headers, body })
  if (!res.ok) {
    // A rejected form submission or a late response must not end a newer session.
    if (res.status === 401 && session && !init.signal?.aborted) {
      expireSession(session)
    }
    const error = errorBodySchema.safeParse(await res.json().catch(() => null))
    throw new HttpError(url, res.status, error.data?.code)
  }
  return res.json()
}
