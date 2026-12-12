import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { AwsClient } from 'aws4fetch'
import { NextResponse } from 'next/server'
import { env } from '@/env'
import { favoritesSchema, NO_FAVORITES, type Favorites } from '@/lib/favorites'

/** The object key in the bucket; sync_r2.sh leaves user/ alone. */
const KEY = 'user/favorites.json'

/** The file and a version to write against; `version` is null while there is no file yet. */
type Snapshot = { favorites: Favorites; version: string | null }

type Store = {
  read(): Promise<Snapshot>
  /** False, and nothing written, if the file changed since `version` was read. */
  write(favorites: Favorites, version: string | null): Promise<boolean>
}

/**
 * Where favorites are kept, or null when they are off: production needs both the R2 keys
 * and FAVORITES_TOKEN. Development without the keys keeps the file in pipeline/library/,
 * the local copy of the bucket.
 */
export function favoritesStore(): Store | null {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env
  const production = process.env.NODE_ENV === 'production'
  if (production && !env.FAVORITES_TOKEN) {
    return null
  }
  if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
    return r2Store(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)
  }
  return production ? null : fileStore()
}

/** A JSON answer that no cache keeps: favorites change from any device. */
export function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

/** The store, or the response to send instead: 503 while favorites are off, 401 without the token. */
export async function openFavorites(request: Request) {
  const store = favoritesStore()
  if (!store) {
    return {
      error: jsonNoStore({ error: 'favorites are not configured' }, 503),
    }
  }
  if (!(await checkToken(request))) {
    return { error: jsonNoStore({ error: 'wrong or missing token' }, 401) }
  }
  return { store }
}

/**
 * A wrong token waits this long for its 401, to slow guessing. The page also locks the field after
 * a few misses (components/favorites/token-lockout.ts); stopping scripts is the Vercel Firewall's job.
 */
const WRONG_TOKEN_DELAY_MS = 1000

/** Whether the request may use favorites; a wrong token is answered only after a pause. */
export async function checkToken(request: Request): Promise<boolean> {
  if (authorized(request)) {
    return true
  }
  // No token at all is a device that has not asked yet: answer at once.
  if (request.headers.has('authorization')) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_TOKEN_DELAY_MS))
  }
  return false
}

/** Whether the request carries FAVORITES_TOKEN; anyone may in development when it is unset. */
function authorized(request: Request): boolean {
  const expected = env.FAVORITES_TOKEN
  if (!expected) {
    return process.env.NODE_ENV !== 'production'
  }
  const given = /^Bearer (.+)$/.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]
  // Compare digests: timingSafeEqual needs equal lengths, and this hides the token's length.
  return given != null && timingSafeEqual(sha256(given), sha256(expected))
}

function sha256(text: string): Buffer {
  return createHash('sha256').update(text).digest()
}

function parse(text: string): Favorites {
  return favoritesSchema.parse(JSON.parse(text))
}

function serialize(favorites: Favorites): string {
  return `${JSON.stringify(favorites, null, 2)}\n`
}

/** R2's S3 API, with conditional writes (If-Match / If-None-Match) against the ETag. */
function r2Store(
  account: string,
  accessKeyId: string,
  secretAccessKey: string,
): Store {
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: 'auto',
  })
  const url = `https://${account}.r2.cloudflarestorage.com/${env.R2_BUCKET}/${KEY}`
  // Sign (the payload is left unsigned), then send the body as a string: a signed Request's
  // body is a stream, which goes out chunked, and R2 refuses a PUT without Content-Length.
  // `no-store` keeps it out of Next's fetch cache: this file must always be read fresh.
  const send = async ({ body, ...init }: { body?: string } & RequestInit) => {
    const signed = await client.sign(url, init)
    return fetch(signed.url, {
      method: signed.method,
      headers: signed.headers,
      body,
      cache: 'no-store',
    })
  }

  return {
    async read() {
      // Uncompressed: a compressed response carries a weak ETag (W/"…"), which If-Match never matches.
      const res = await send({
        method: 'GET',
        headers: { 'Accept-Encoding': 'identity' },
      })
      if (res.status === 404) {
        return { favorites: NO_FAVORITES, version: null }
      }
      if (!res.ok) {
        throw new Error(`R2 GET ${KEY}: HTTP ${res.status}`)
      }
      return {
        favorites: parse(await res.text()),
        version: res.headers.get('etag'),
      }
    },
    async write(favorites, version) {
      const res = await send({
        method: 'PUT',
        body: serialize(favorites),
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...(version === null
            ? { 'If-None-Match': '*' }
            : { 'If-Match': version }),
        },
      })
      // 412: changed since read. 409: another write to it is in progress.
      if (res.status === 412 || res.status === 409) {
        return false
      }
      if (!res.ok) {
        throw new Error(`R2 PUT ${KEY}: HTTP ${res.status}`)
      }
      return true
    },
  }
}

/** Development only: one process and one person, so check-then-write is good enough. */
function fileStore(): Store {
  const file = join(process.cwd(), '..', 'pipeline', 'library', KEY)
  const load = async () => {
    const text = await readFile(file, 'utf8').catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') {
          return null
        }
        throw e
      },
    )
    return {
      text,
      version:
        text === null ? null : createHash('sha1').update(text).digest('hex'),
    }
  }

  return {
    async read() {
      const { text, version } = await load()
      return { favorites: text === null ? NO_FAVORITES : parse(text), version }
    },
    async write(favorites, version) {
      if ((await load()).version !== version) {
        return false
      }
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, serialize(favorites))
      return true
    },
  }
}
