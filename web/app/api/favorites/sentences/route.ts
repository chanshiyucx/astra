import { audioUrl, getCatalog, getLesson } from '@/lib/content'
import {
  FAVORITES_FILE,
  toFavoriteSentence,
  type FavoriteLesson,
} from '@/lib/favorites/model'
import { jsonNoStore } from '@/lib/http'
import { lessonNumber } from '@/lib/schema'
import { placeRecords } from '@/lib/sentence-records'
import { openUserFile } from '@/lib/user-data'

export async function GET(request: Request) {
  const { store, error } = await openUserFile(request, FAVORITES_FILE)
  if (error) return error
  const [{ value: favorites }, { lessons }] = await Promise.all([
    store.read(),
    getCatalog(),
  ])
  const found = await Promise.all(
    lessons
      .filter((entry) => favorites.lessons[entry.id]?.length)
      .map(async (entry): Promise<FavoriteLesson | null> => {
        const lesson = await getLesson(entry.dir)
        if (!lesson) return null
        const placed = placeRecords(
          favorites.lessons[entry.id],
          lesson.sentences,
        )
        return {
          id: entry.id,
          number: lessonNumber(entry.dir),
          title: entry.title,
          audio: audioUrl(entry, lesson),
          sentences: lesson.sentences.flatMap((s) =>
            placed.has(s.id) && s.start !== null ? [toFavoriteSentence(s)] : [],
          ),
        }
      }),
  )
  const groups = found.filter((l) => l !== null && l.sentences.length > 0)
  return jsonNoStore({ favorites, groups })
}
