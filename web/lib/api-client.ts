/** One token unlocks favorites and stats; the key predates stats. */
const TOKEN_KEY = 'astra.favorites-token'

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`)
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpError && error.status === 401
}

export function isUnavailable(error: unknown): boolean {
  return error instanceof HttpError && error.status === 503
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // Storage may be unavailable in restricted browsing modes.
  }
}

export function clearStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage may be unavailable in restricted browsing modes.
  }
}

/** Calls one of the site's own APIs with the stored token; throws HttpError on failure. */
export async function callApi(
  url: string,
  init?: RequestInit & { token?: string },
): Promise<unknown> {
  const { token: explicitToken, ...requestInit } = init ?? {}
  const headers = new Headers(requestInit.headers)
  if (!headers.has('Authorization')) {
    const token = explicitToken ?? getStoredToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (requestInit.body !== undefined && requestInit.body !== null) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(url, { ...requestInit, headers })
  if (!res.ok) {
    throw new HttpError(url, res.status)
  }
  return res.json()
}
