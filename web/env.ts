import { createEnv } from '@t3-oss/env-nextjs'
import { z } from 'zod'

export const env = createEnv({
  server: {
    ASSETS_URL: z.url().default('https://assets.astra.shiyu.me'),

    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET: z.string().default('astra'),
    // Guards every /api route. lib/user-data.ts reports a missing one, so the
    // build does not need it.
    FAVORITES_TOKEN: z.string().optional(),

    // Sentence explanations; without a key the Explain action is hidden.
    GEMINI_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().default('gemini-4-hydrogen'),
  },
  experimental__runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})
