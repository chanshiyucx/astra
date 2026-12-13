import { LessonNav, type LessonItem } from '@/components/shell/lesson-nav'
import { cn } from '@/lib/cn'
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

const SKELETON_TITLES = ['w-3/5', 'w-2/5', 'w-1/2', 'w-3/4', 'w-1/3', 'w-3/5']

/** Matches the tabs and rows of LessonNav, so the sidebar doesn't shift when it loads. */
export function LessonListSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden>
      <div className="h-10 rounded-xl bg-overlay" />
      <ul className="-mt-2 space-y-0.5 motion-safe:animate-pulse">
        {SKELETON_TITLES.map((width, i) => (
          <li key={i} className="flex h-9 items-center gap-2.5 px-2.5">
            <span className="h-2.5 w-[4ch] rounded-xs bg-overlay" />
            <span className={cn('h-3.5 rounded-sm bg-overlay', width)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
