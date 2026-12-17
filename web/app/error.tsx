'use client'

import { MobileHeader } from '@/components/shell/nav'
import { Notice } from '@/components/shell/notice'

/** Replaces only the page, so the sidebar still leads somewhere else. */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <>
      <MobileHeader title="Something went wrong" />
      <Notice action={{ label: 'Try again', onClick: retry }}>
        <p role="alert">Couldn’t show this page.</p>
      </Notice>
    </>
  )
}
