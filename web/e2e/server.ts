// Serves the fixture lessons, then builds and starts the app against them.
// A separate distDir keeps this build away from `pnpm build` and `pnpm dev`.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { serveAssets } from '../scripts/serve-assets.mjs'
import {
  APP_PORT,
  ASSETS_PORT,
  ASSETS_URL,
  CATALOG,
  LESSONS,
  silentWav,
} from './fixtures.ts'

const root = (await mkdtemp(join(tmpdir(), 'astra-e2e-'))) + sep
await writeFile(join(root, 'catalog.json'), JSON.stringify(CATALOG))
for (const { dir, lesson } of LESSONS) {
  const folder = join(root, 'lessons', dir)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'alignment.json'), JSON.stringify(lesson))
  await writeFile(join(folder, lesson.audio), silentWav(lesson.duration))
}
const assets = await serveAssets(root, ASSETS_PORT)

// Blank every secret .env.local may hold: the tests mock /api in the browser,
// and the server must never reach R2, Gemini or a real token.
const env = {
  ...process.env,
  NEXT_DIST_DIR: '.next/e2e',
  ASSETS_URL,
  FAVORITES_TOKEN: '',
  GEMINI_KEY: '',
  R2_ACCOUNT_ID: '',
  R2_ACCESS_KEY_ID: '',
  R2_SECRET_ACCESS_KEY: '',
}

const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next')

function run(args: string[]) {
  const child = spawn(process.execPath, [nextBin, ...args], {
    stdio: 'inherit',
    env,
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => child.kill(signal))
  }
  return new Promise<number>((resolve) =>
    child.on('exit', (code) => resolve(code ?? 1)),
  )
}

const built = await run(['build'])
const code = built === 0 ? await run(['start', '-p', String(APP_PORT)]) : built
assets.close()
process.exit(code)
