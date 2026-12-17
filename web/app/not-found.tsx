import type { Metadata } from 'next'
import { MobileHeader } from '@/components/shell/nav'
import { Notice } from '@/components/shell/notice'

export const metadata: Metadata = { title: 'Not found' }

export default function NotFound() {
  return (
    <>
      <MobileHeader title="Not found" />
      <Notice action={{ label: 'Back to lessons', href: '/' }}>
        This page doesn’t exist.
      </Notice>
    </>
  )
}
