import type { Metadata } from 'next'
import { Suspense } from 'react'
import { MobileHeader } from '@/components/shell/nav'
import { StatsLoading, StatsView } from '@/components/stats/stats-view'

export const metadata: Metadata = { title: 'Stats' }

export default function StatsPage() {
  return (
    <>
      <MobileHeader title="Stats" />
      <Suspense fallback={<StatsLoading />}>
        <StatsView />
      </Suspense>
    </>
  )
}
