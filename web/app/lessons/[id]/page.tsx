import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { LessonReader } from '@/components/lesson/lesson-reader'
import { ReaderSkeleton } from '@/components/player/reader-skeleton'
import { MobileHeader } from '@/components/shell/nav'
import { audioUrl, findLesson, getCatalog, getLesson } from '@/lib/content'
import { toReaderLesson } from '@/lib/schema'

export async function generateStaticParams() {
  const { lessons } = await getCatalog()
  // Cache Components needs at least one entry; an unknown slug renders notFound().
  return lessons.length > 0
    ? lessons.map((lesson) => ({ id: lesson.id }))
    : [{ id: '__none__' }]
}

// The per-lesson title reads params, which partial prefetching's shared shell
// cannot include. Let the title stream; the route still prerenders.
export const instant = false

export async function generateMetadata({
  params,
}: PageProps<'/lessons/[id]'>): Promise<Metadata> {
  const entry = await findLesson((await params).id)
  return { title: entry?.title ?? 'Lesson not found' }
}

export default function LessonPage({ params }: PageProps<'/lessons/[id]'>) {
  return (
    <Suspense
      fallback={
        // Keep the phone header, and with it the menu, while the lesson loads.
        <>
          <MobileHeader />
          <ReaderSkeleton withTitle />
        </>
      }
    >
      <LessonContent params={params} />
    </Suspense>
  )
}

async function LessonContent({
  params,
}: Pick<PageProps<'/lessons/[id]'>, 'params'>) {
  const entry = await findLesson((await params).id)
  const lesson = entry && (await getLesson(entry.dir))
  if (!entry || !lesson) {
    notFound()
  }
  return (
    <LessonReader
      key={entry.id}
      lessonId={entry.id}
      lesson={toReaderLesson(lesson)}
      title={entry.title}
      audioSrc={audioUrl(entry, lesson)}
    />
  )
}
