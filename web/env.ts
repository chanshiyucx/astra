import { createEnv } from '@t3-oss/env-nextjs'
import { z } from 'zod'

export const env = createEnv({
  server: {
    /** The R2 bucket (pipeline/library/ synced by sync_r2.sh). `pnpm dev:local` points it at a local copy. */
    ASSETS_URL: z.url().default('https://assets.astra.shiyu.me'),

    /**
     * Favorites live in the same bucket at user/favorites.json, written through R2's S3 API.
     * Without these, development keeps them in pipeline/library/user/ and production turns them off.
     */
    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET: z.string().default('astra'),
    /**
     * The passphrase each device enters once to read and change favorites. Optional in development.
     * No format rules here: a bad value would fail every page, not just favorites.
     */
    FAVORITES_TOKEN: z.string().optional(),
  },
  experimental__runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})
