// `pnpm dev:local`: `next dev` reading lessons from ../pipeline/library instead of R2, to preview
// lessons before they are synced. Serves that directory on a free local port, with the HTTP Range
// support audio seeking needs, and hands its address to Next.js as ASSETS_URL.
// Extra arguments go to `next dev`, e.g. `pnpm dev:local --port 3001`.
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../pipeline/library/', import.meta.url))
const types = {
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
}

const server = createServer(async (req, res) => {
  const file = normalize(
    join(
      root,
      decodeURIComponent(new URL(req.url, 'http://localhost').pathname),
    ),
  )
  const info = file.startsWith(root) ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) return res.writeHead(404).end()

  const size = info.size
  const headers = {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  let start = 0
  let end = size - 1
  if (range) {
    ;[start, end] =
      range[1] === '' // "bytes=-N" is the last N bytes
        ? [Math.max(0, size - Number(range[2])), size - 1]
        : [
            Number(range[1]),
            range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1),
          ]
    if (start < 0 || start > end) {
      return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  res.writeHead(range ? 206 : 200, {
    ...headers,
    'Content-Length': end - start + 1,
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(file, { start, end }).pipe(res)
})

server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`
  console.log(`Lessons: ${root} served at ${url}`)
  const next = spawn('next', ['dev', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, ASSETS_URL: url },
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => next.kill(signal))
  next.on('exit', (code) => {
    server.close()
    process.exit(code ?? 0)
  })
})
