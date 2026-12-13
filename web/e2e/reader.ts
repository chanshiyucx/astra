import type { Page } from '@playwright/test'

/** A timed word in the transcript, by its exact text. */
export function word(page: Page, text: string, nth = 0) {
  return page
    .locator('[data-start]', { hasText: new RegExp(`^${text}$`) })
    .nth(nth)
}

/** A sentence in the transcript, by the start of its text. */
export function sentence(page: Page, start: string) {
  return page.locator('[data-sentence]', { hasText: start })
}

/** The A or B loop flag drawn in a sentence. */
export function flag(page: Page, start: string, label: 'A' | 'B') {
  return sentence(page, start).locator('span[aria-hidden]', {
    hasText: new RegExp(`^${label}$`),
  })
}

export function selectedText(page: Page) {
  return page.evaluate(() => document.getSelection()?.toString().trim() ?? '')
}
