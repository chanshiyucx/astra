import { expireSession, getSession } from './access.ts'

export class HttpError extends Error {
  readonly url: string
  readonly status: number

  constructor(url: string, status: number) {
    super(`${url}: HTTP ${status}`)
    this.url = url
    this.status = status
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpError && error.status === 401
}

export function isUnavailable(error: unknown): boolean {
  return error instanceof HttpError && error.status === 503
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
    throw new HttpError(url, res.status)
  }
  return res.json()
}
