// `next dev` against the local pipeline/library instead of R2.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { serveAssets } from './serve-assets.mjs'

const root = fileURLToPath(new URL('../../pipeline/library/', import.meta.url))
const assets = await serveAssets(root)
console.log(`Lessons: ${root} served at ${assets.url}`)

const next = spawn('next', ['dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ASSETS_URL: assets.url },
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => next.kill(signal))
}
next.on('exit', (code) => {
  assets.close()
  process.exit(code ?? 0)
})
