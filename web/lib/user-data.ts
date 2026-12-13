import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { AwsClient } from 'aws4fetch'
import type { z } from 'zod'
import { env } from '@/env'
import { ApiCode } from '@/lib/api-codes'
import { apiError, type OrResponse } from '@/lib/http'
import type { VersionedStore } from '@/lib/versioned'

/** A JSON document under user/ in the bucket, the only data the website writes (preserved by sync_r2.sh). */
export type UserFile<T> = {
  key: `user/${string}.json`
  schema: z.ZodType<T>
  empty: T
}

type OpenUserFile = <T>(file: UserFile<T>) => VersionedStore<T>

const WRONG_TOKEN_DELAY_MS = 1000
const R2_TIMEOUT_MS = 10_000

/** Opens a user file after checking the request's token. */
export async function openUserFile<T>(
  request: Request,
  file: UserFile<T>,
): Promise<OrResponse<{ store: VersionedStore<T> }>> {
  const { open, error } = await authorize(request)
  return error ? { error } : { store: open(file) }
}

/** Check the token once before opening one or more files for this request. */
export async function authorize(
  request: Request,
): Promise<OrResponse<{ open: OpenUserFile }>> {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env
  const production = process.env.NODE_ENV === 'production'
  const configured = R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY
  if (production && (!env.FAVORITES_TOKEN || !configured)) {
    return { error: apiError(503, 'not configured', ApiCode.NotConfigured) }
  }
  if (!(await checkToken(request))) {
    return { error: apiError(401, 'wrong or missing token') }
  }
  const client = configured
    ? new AwsClient({
        accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY,
        service: 's3',
        region: 'auto',
      })
    : null
  const open: OpenUserFile = (file) => {
    if (client && R2_ACCOUNT_ID) {
      return r2Store(file, client, R2_ACCOUNT_ID)
    }
    if (process.env.NODE_ENV !== 'production') {
      return localStore(file)
    }
    throw new Error('R2 storage is not configured')
  }
  return { open }
}

async function checkToken(request: Request): Promise<boolean> {
  if (authorized(request)) return true
  if (request.headers.has('authorization')) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_TOKEN_DELAY_MS))
  }
  return false
}

function authorized(request: Request): boolean {
  const expected = env.FAVORITES_TOKEN
  if (!expected) return process.env.NODE_ENV !== 'production'
  const given = /^Bearer (.+)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1]
  // timingSafeEqual requires equal-length inputs.
  return given !== undefined && timingSafeEqual(sha256(given), sha256(expected))
}

function sha256(text: string): Buffer {
  return createHash('sha256').update(text).digest()
}

function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

function r2Store<T>(
  { key, schema, empty }: UserFile<T>,
  client: AwsClient,
  account: string,
): VersionedStore<T> {
  const url = `https://${account}.r2.cloudflarestorage.com/${env.R2_BUCKET}/${key}`
  // R2 requires Content-Length, which a streamed body omits.
  const send = async ({ body, ...init }: { body?: string } & RequestInit) => {
    const signed = await client.sign(url, init)
    return fetch(signed.url, {
      method: signed.method,
      headers: signed.headers,
      body,
      signal: AbortSignal.timeout(R2_TIMEOUT_MS),
      cache: 'no-store',
    })
  }

  return {
    async read() {
      // Compression can produce weak ETags that fail If-Match.
      const res = await send({
        method: 'GET',
        headers: { 'Accept-Encoding': 'identity' },
      })
      if (res.status === 404) return { value: empty, version: null }
      if (!res.ok) throw new Error(`R2 GET ${key}: HTTP ${res.status}`)
      return {
        value: schema.parse(JSON.parse(await res.text())),
        version: res.headers.get('etag'),
      }
    },
    async write(value, version) {
      const res = await send({
        method: 'PUT',
        body: serialize(value),
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...(version === null
            ? { 'If-None-Match': '*' }
            : { 'If-Match': version }),
        },
      })
      // 412: stale ETag. 409: concurrent write.
      if (res.status === 412 || res.status === 409) return false
      if (!res.ok) throw new Error(`R2 PUT ${key}: HTTP ${res.status}`)
      return true
    },
  }
}

/** Development without R2 keys: the same file under pipeline/library/. */
function localStore<T>({ key, schema, empty }: UserFile<T>): VersionedStore<T> {
  if (key.split('/').includes('..')) {
    throw new Error(`Invalid user file key: ${key}`)
  }
  const file = join(process.cwd(), '..', 'pipeline', 'library', key)
  const load = async () => {
    const text = await readFile(file, 'utf8').catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return null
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
      return {
        value: text === null ? empty : schema.parse(JSON.parse(text)),
        version,
      }
    },
    async write(value, version) {
      await mkdir(dirname(file), { recursive: true })
      // An exclusive staging file serializes local writers across dev workers.
      // Readers always see a complete document, even during a write.
      const staging = file + '.tmp'
      const handle = await open(staging, 'wx').catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'EEXIST') return null
          throw error
        },
      )
      if (!handle) return false
      let committed = false
      try {
        if ((await load()).version !== version) return false
        await handle.writeFile(serialize(value))
        await rename(staging, file)
        committed = true
        return true
      } finally {
        await handle.close()
        if (!committed) await rm(staging, { force: true })
      }
    },
  }
}
