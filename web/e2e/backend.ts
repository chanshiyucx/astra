// An in-memory stand-in for /api, built on the same merge logic as the routes.
import type { Page, Route } from '@playwright/test'
import {
  removeExplanation,
  saveExplanation,
  type ExplanationEntry,
  type ExplanationsFile,
} from '../lib/explain/model.ts'
import {
  applyChange,
  NO_FAVORITES,
  type FavoriteLesson,
  type Favorites,
  type FavoritesChange,
} from '../lib/favorites/model.ts'
import {
  mergeProgress,
  NO_PROGRESS,
  type ProgressData,
} from '../lib/progress/model.ts'
import { lessonNumber } from '../lib/schema.ts'
import { placeRecords, type PlainSentence } from '../lib/sentence-records.ts'
import {
  applyDelta,
  NO_STATS,
  type Stats,
  type StatsDelta,
} from '../lib/stats/model.ts'
import { audioUrl, LESSONS } from './fixtures.ts'

export type ApiCall = { method: string; path: string; body: unknown }

export class FakeBackend {
  progress: ProgressData = NO_PROGRESS
  favorites: Favorites = NO_FAVORITES
  stats: Stats = NO_STATS
  explanations: Record<string, ExplanationsFile> = {}
  explainEnabled = true
  /** Every request the page sent, oldest first. */
  readonly calls: ApiCall[] = []

  async install(page: Page) {
    await page.route('**/api/**', (route) => this.handle(route))
  }

  /** Requests so far for `method` and a path starting with `path`. */
  sent(method: string, path: string): ApiCall[] {
    return this.calls.filter(
      (c) => c.method === method && c.path.startsWith(path),
    )
  }

  /** Seeds favorites, as if these sentences had been starred. */
  favorite(lesson: string, sentences: PlainSentence[]) {
    this.favorites = applyChange(
      this.favorites,
      {
        lesson,
        on: true,
        sentences: sentences.map(({ id, text }) => ({ sentence: id, text })),
      },
      new Date().toISOString(),
    )
  }

  explain(lesson: string, sentence: number): ExplanationEntry {
    const { text } = findLesson(lesson).lesson.sentences[sentence]
    return {
      sentence,
      text,
      at: new Date().toISOString(),
      model: 'fake-model',
      prompt: 1,
      result: {
        translation: `译文：${text}`,
        chunks: [
          {
            phrase: 'end up doing sth',
            surface: text.includes('end up') ? 'end up' : null,
            meaning: '最后做了',
            note: null,
            examples: [{ en: 'We ended up staying.', zh: '我们最后留下了。' }],
          },
        ],
        grammar: null,
      },
    }
  }

  private async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const body: unknown = request.postDataJSON()
    this.calls.push({ method, path: url.pathname + url.search, body })
    const reply = this.respond(method, url, body)
    await route.fulfill(
      reply === undefined
        ? { status: 404, json: { error: 'not mocked' } }
        : { json: reply },
    )
  }

  private respond(method: string, url: URL, body: unknown): unknown {
    switch (`${method} ${url.pathname}`) {
      case 'GET /api/progress':
        return this.progress
      case 'POST /api/progress':
        this.progress = mergeProgress(this.progress, body as ProgressData)
        return this.progress
      case 'GET /api/favorites':
        return this.favorites
      case 'POST /api/favorites':
        this.favorites = applyChange(
          this.favorites,
          body as FavoritesChange,
          new Date().toISOString(),
        )
        return this.favorites
      case 'GET /api/favorites/sentences':
        return { favorites: this.favorites, groups: this.favoriteGroups() }
      case 'GET /api/stats':
        return this.statsReply()
      case 'POST /api/stats':
        this.stats = applyDelta(this.stats, body as StatsDelta)
        return this.statsReply()
      case 'GET /api/explain':
        return this.explanationsReply(url.searchParams.getAll('lesson'))
      case 'POST /api/explain': {
        const { lesson, sentence } = body as {
          lesson: string
          sentence: number
        }
        const entry = this.explain(lesson, sentence)
        this.explanations[lesson] = saveExplanation(this.file(lesson), entry)
        return { entry, created: true }
      }
      case 'DELETE /api/explain': {
        const { lesson, ...target } = body as {
          lesson: string
          sentence: number
          text: string
        }
        this.explanations[lesson] = removeExplanation(this.file(lesson), target)
        return { ok: true }
      }
    }
  }

  private file(lesson: string): ExplanationsFile {
    return this.explanations[lesson] ?? { schema: 1, items: [] }
  }

  private favoriteGroups(): FavoriteLesson[] {
    return LESSONS.flatMap((draft) => {
      const placed = placeRecords(
        this.favorites.lessons[draft.id] ?? [],
        draft.lesson.sentences,
      )
      const sentences = draft.lesson.sentences.filter(
        (s) => placed.has(s.id) && s.start !== null,
      )
      return sentences.length === 0
        ? []
        : [
            {
              id: draft.id,
              number: lessonNumber(draft.dir),
              title: draft.title,
              audio: audioUrl(draft),
              sentences,
            },
          ]
    })
  }

  private statsReply() {
    const { days, lessons } = this.stats
    return { stats: { days, lessons } }
  }

  private explanationsReply(ids: string[]) {
    const lessons = Object.fromEntries(
      LESSONS.filter(({ id }) => ids.includes(id)).map(({ id, lesson }) => [
        id,
        [...placeRecords(this.file(id).items, lesson.sentences)],
      ]),
    )
    return { enabled: this.explainEnabled, lessons }
  }
}

function findLesson(id: string) {
  const found = LESSONS.find((l) => l.id === id)
  if (!found) throw new Error(`No fixture lesson ${id}`)
  return found
}
