// A static server for lesson assets, with range support for audio seeking.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

/**
 * Serves `root` (a directory path ending in a separator) on 127.0.0.1.
 * Port 0 picks a free port.
 * @returns {Promise<{ url: string, close: () => void }>}
 */
export function serveAssets(root, port = 0) {
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    }
    let pathname
    try {
      pathname = decodeURIComponent(
        new URL(req.url, 'http://localhost').pathname,
      )
    } catch {
      return res.writeHead(400).end()
    }
    const file = normalize(join(root, pathname))
    const info = file.startsWith(root)
      ? await stat(file).catch(() => null)
      : null
    if (!info?.isFile()) return res.writeHead(404).end()

    const size = info.size
    const headers = {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    }
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    if (size === 0) {
      if (range) {
        return res.writeHead(416, { 'Content-Range': 'bytes */0' }).end()
      }
      return res.writeHead(200, { ...headers, 'Content-Length': 0 }).end()
    }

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
    const stream = createReadStream(file, { start, end })
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => server.close(),
      })
    })
  })
}
