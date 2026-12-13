import { expireSession, getSession } from './access.ts'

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

export function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpError && error.status === 401
}

export function isNotConfigured(error: unknown): boolean {
  return (
    error instanceof HttpError &&
    error.status === 503 &&
    error.code === 'NOT_CONFIGURED'
  )
}

/** Calls one of the site's own APIs with the stored token; throws HttpError on failure. */
export async function callApi(
  url: string,
  init?: RequestInit & { token?: string },
): Promise<unknown> {
  const { token: explicitToken, ...requestInit } = init ?? {}
  const headers = new Headers(requestInit.headers)
  const session =
    explicitToken === undefined && !headers.has('Authorization')
      ? getSession()
      : null
  const token = explicitToken ?? session?.token
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (requestInit.body !== undefined && requestInit.body !== null) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(url, { ...requestInit, headers })
  if (!res.ok) {
    // A rejected form submission or a late response must not end a newer session.
    if (res.status === 401 && session && !requestInit.signal?.aborted) {
      expireSession(session)
    }
    // A proxy can return the same HTTP status without our application code.
    const body: unknown = await res.json().catch(() => null)
    const code =
      body &&
      typeof body === 'object' &&
      'code' in body &&
      typeof body.code === 'string'
        ? body.code
        : undefined
    throw new HttpError(url, res.status, code)
  }
  return res.json()
}
