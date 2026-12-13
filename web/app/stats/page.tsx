import type { Metadata } from 'next'
import { MobileHeader } from '@/components/shell/nav'
import { StatsView } from '@/components/stats/stats-view'
import { getCatalog } from '@/lib/content'
import { lessonNumber } from '@/lib/schema'

export const metadata: Metadata = { title: 'Stats' }

export default async function StatsPage() {
  const { lessons } = await getCatalog()
  return (
    <>
      <MobileHeader title="Stats" />
      <StatsView
        catalog={lessons.map((lesson) => ({
          id: lesson.id,
          number: lessonNumber(lesson.dir),
          title: lesson.title,
        }))}
      />
    </>
  )
}
