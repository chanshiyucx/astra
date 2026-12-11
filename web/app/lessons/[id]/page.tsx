import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { Reader } from '@/components/reader/reader'
import { audioUrl, findLesson, getCatalog, getLesson } from '@/lib/content'

export async function generateStaticParams() {
  const { lessons } = await getCatalog()
  // Cache Components needs at least one entry; an unknown slug renders notFound().
  return lessons.length > 0
    ? lessons.map((lesson) => ({ id: lesson.id }))
    : [{ id: '__none__' }]
}

export async function generateMetadata({
  params,
}: PageProps<'/lessons/[id]'>): Promise<Metadata> {
  const entry = await findLesson((await params).id)
  return { title: entry?.title ?? '未找到课程' }
}

export default function LessonPage({ params }: PageProps<'/lessons/[id]'>) {
  return (
    <Suspense fallback={<ReaderSkeleton />}>
      <LessonReader params={params} />
    </Suspense>
  )
}

async function LessonReader({
  params,
}: Pick<PageProps<'/lessons/[id]'>, 'params'>) {
  const entry = await findLesson((await params).id)
  const lesson = entry && (await getLesson(entry.dir))
  if (!entry || !lesson) {
    notFound()
  }
  return (
    <Reader
      key={entry.id}
      lessonId={entry.id}
      lesson={lesson}
      title={entry.title}
      audioSrc={audioUrl(entry, lesson)}
    />
  )
}

function ReaderSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[720px] space-y-4 px-6 pt-6 md:px-10 md:pt-16"
      aria-hidden
    >
      <div className="mb-10 h-9 w-2/3 animate-pulse rounded bg-overlay max-md:hidden" />
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="h-5 animate-pulse rounded bg-overlay"
          style={{ width: `${90 - i * 12}%` }}
        />
      ))}
    </div>
  )
}
