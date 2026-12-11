import { NextResponse } from 'next/server'
import { audioUrl, getCatalog, getLesson } from '@/lib/content'
import { placeFavorites, type FavoriteLesson } from '@/lib/favorites'
import { checkToken, favoritesStore } from '@/lib/favorites-store'
import { lessonNumber } from '@/lib/lesson-id'

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

/**
 * Every favorite sentence with what playing it needs, lessons in catalog order. Only these
 * sentences are sent, not the lessons' whole alignments.
 */
export async function GET(request: Request) {
  const store = favoritesStore()
  if (!store) {
    return reply({ error: 'favorites are not configured' }, 503)
  }
  if (!(await checkToken(request))) {
    return reply({ error: 'wrong or missing token' }, 401)
  }
  const [{ favorites }, { lessons }] = await Promise.all([
    store.read(),
    getCatalog(),
  ])
  const found = await Promise.all(
    lessons
      .filter((entry) => favorites.lessons[entry.id]?.length)
      .map(async (entry): Promise<FavoriteLesson | null> => {
        const lesson = await getLesson(entry.dir)
        if (!lesson) {
          return null
        }
        const placed = placeFavorites(
          favorites.lessons[entry.id],
          lesson.sentences,
        )
        return {
          id: entry.id,
          number: lessonNumber(entry.dir),
          title: entry.title,
          audio: audioUrl(entry, lesson),
          sentences: lesson.sentences.filter(
            (s) => placed.has(s.id) && s.start != null,
          ),
        }
      }),
  )
  return reply(found.filter((l) => l !== null && l.sentences.length > 0))
}
