import { test as base } from '@playwright/test'
import { FakeBackend } from './backend.ts'

export { expect } from '@playwright/test'

/** Every test talks to a fresh FakeBackend; seed it before the first goto. */
export const test = base.extend<{ backend: FakeBackend }>({
  backend: [
    async ({ page }, use) => {
      const backend = new FakeBackend()
      await backend.install(page)
      await use(backend)
    },
    { auto: true },
  ],
})
