import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { AwsClient } from 'aws4fetch'
import { NextResponse } from 'next/server'
import { env } from '@/env'
import { favoritesSchema, NO_FAVORITES, type Favorites } from '@/lib/favorites'

const KEY = 'user/favorites.json'

type Snapshot = { favorites: Favorites; version: string | null }

type Store = {
  read(): Promise<Snapshot>
  /** Returns false without writing if `version` is stale. */
  write(favorites: Favorites, version: string | null): Promise<boolean>
}

/** R2 in production (requires keys + token), else local file in development. */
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

export function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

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

const WRONG_TOKEN_DELAY_MS = 1000

export async function checkToken(request: Request): Promise<boolean> {
  if (authorized(request)) {
    return true
  }
  // Delay only wrong tokens; missing token is an unauthenticated device checking status.
  if (request.headers.has('authorization')) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_TOKEN_DELAY_MS))
  }
  return false
}

function authorized(request: Request): boolean {
  const expected = env.FAVORITES_TOKEN
  if (!expected) {
    return process.env.NODE_ENV !== 'production'
  }
  const given = /^Bearer (.+)$/.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]
  // Hash first so timingSafeEqual gets fixed-length buffers and hides token length.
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
  // Send string body directly: a signed Request streams chunked, which R2 rejects without Content-Length.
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
      // Avoid weak ETag (W/"…") from compression, which breaks If-Match.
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
      // 412: stale ETag, 409: concurrent write in progress.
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
