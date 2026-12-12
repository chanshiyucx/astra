import { LessonNav, type LessonItem } from '@/components/shell/lesson-nav'
import { getCatalog } from '@/lib/content'
import { lessonNumber } from '@/lib/schema'

export async function LessonList() {
  const { lessons } = await getCatalog()
  const items: LessonItem[] = lessons.map((lesson) => ({
    id: lesson.id,
    number: lessonNumber(lesson.dir),
    title: lesson.title,
    duration: lesson.duration,
  }))
  return <LessonNav lessons={items} />
}

export function LessonListSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="h-9.5 rounded-[11px] bg-overlay" />
      <ul className="space-y-2 px-2">
        {[0, 1, 2].map((i) => (
          <li key={i} className="h-5 animate-pulse rounded bg-overlay" />
        ))}
      </ul>
    </div>
  )
}
