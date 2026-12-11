import { createEnv } from '@t3-oss/env-nextjs'
import { z } from 'zod'

export const env = createEnv({
  server: {
    /** The R2 bucket (pipeline/library/ synced by sync_r2.sh). `pnpm dev:local` points it at a local copy. */
    ASSETS_URL: z.url().default('https://assets.astra.shiyu.me'),
  },
  experimental__runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})
