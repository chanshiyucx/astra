export const TOKEN_KEY = 'astra.favorites-token'
const API = '/api/favorites'

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`)
  }
}

export async function callFavorites(
  path = '',
  init?: RequestInit,
): Promise<unknown> {
  const headers = new Headers(init?.headers)
  if (!headers.has('Authorization')) {
    const token = localStorage.getItem(TOKEN_KEY)
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }
  if (init?.body != null) {
    headers.set('Content-Type', 'application/json')
  }
  const url = `${API}${path}`
  const res = await fetch(url, { ...init, headers })
  if (!res.ok) {
    throw new HttpError(url, res.status)
  }
  return res.json()
}
