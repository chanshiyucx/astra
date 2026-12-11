import { LessonLink } from "@/components/lesson-link";
import { getCatalog } from "@/lib/content";
import { lessonNumber } from "@/lib/lesson-id";
import { formatTime } from "@/lib/timeline";

export async function LessonList() {
  const { lessons } = await getCatalog();
  if (lessons.length === 0) {
    return <p className="px-2 py-1 text-sm text-muted">还没有课程</p>;
  }
  return (
    <ul className="space-y-0.5">
      {lessons.map((lesson) => (
        <li key={lesson.id}>
          <LessonLink href={`/lessons/${lesson.id}`}>
            <span className="w-9 shrink-0 font-mono text-xs text-muted">{lessonNumber(lesson.dir)}</span>
            <span className="min-w-0 flex-1 truncate">{lesson.title}</span>
            <span className="shrink-0 font-mono text-xs text-muted">{formatTime(lesson.duration / 1000)}</span>
          </LessonLink>
        </li>
      ))}
    </ul>
  );
}

export function LessonListSkeleton() {
  return (
    <ul className="space-y-2 px-2 py-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <li key={i} className="h-5 animate-pulse rounded bg-overlay" />
      ))}
    </ul>
  );
}
