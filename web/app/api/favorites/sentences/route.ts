import { audioUrl, getCatalog, getLesson } from '@/lib/content'
import { placeFavorites, type FavoriteLesson } from '@/lib/favorites/model'
import { openFavorites } from '@/lib/favorites/store'
import { lessonNumber } from '@/lib/schema'
import { jsonNoStore } from '@/lib/user-data'

export async function GET(request: Request) {
  const { store, error } = await openFavorites(request)
  if (error) {
    return error
  }
  const [favorites, { lessons }] = await Promise.all([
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
            (s) => placed.has(s.id) && s.start !== null,
          ),
        }
      }),
  )
  const groups = found.filter((l) => l !== null && l.sentences.length > 0)
  return jsonNoStore(
    new URL(request.url).searchParams.has('snapshot')
      ? { favorites, groups }
      : groups,
  )
}
