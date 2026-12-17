import { expect, type Page } from '@playwright/test'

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

/** The panel explaining a sentence of the lesson. */
export function explanation(page: Page) {
  return page.getByRole('complementary', { name: 'Sentence explanation' })
}

/** Moves the playhead into a word and waits for its highlight. */
export async function seekTo(page: Page, text: string) {
  const target = word(page, text)
  const start = Number(await target.getAttribute('data-start'))
  await page.locator('audio').evaluate((el: HTMLAudioElement, ms) => {
    el.currentTime = ms / 1000
  }, start + 50)
  await expect(target).toHaveAttribute('data-current', 'true')
}

export function selectedText(page: Page) {
  return page.evaluate(() => document.getSelection()?.toString().trim() ?? '')
}

/** Wait on the playhead, not the clock: audio output can be slow to start. */
export async function listenFor(page: Page, ms: number) {
  const audio = page.locator('audio')
  const playhead = () =>
    audio.evaluate((el: HTMLAudioElement) => el.currentTime * 1000)
  const from = await playhead()
  await expect
    .poll(async () => (await playhead()) - from, { intervals: [100] })
    .toBeGreaterThan(ms)
}
