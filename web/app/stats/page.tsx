import type { Metadata } from 'next'
import { MobileHeader } from '@/components/shell/nav'
import { StatsView } from '@/components/stats/stats-view'
import { getCatalog } from '@/lib/content'
import { lessonNumber } from '@/lib/schema'

export const metadata: Metadata = { title: '学习统计' }

export default async function StatsPage() {
  const { lessons } = await getCatalog()
  return (
    <>
      <MobileHeader title="学习统计" />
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
