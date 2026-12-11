import type { Metadata } from 'next'
import { FavoritesReader } from '@/components/favorites/favorites-reader'
import { MobileHeader } from '@/components/nav'

export const metadata: Metadata = { title: '我的收藏' }

/** Every favorite sentence, all lessons in one list; the sidebar's 我的收藏 tab. */
export default function FavoritesPage() {
  return (
    <>
      <MobileHeader title="我的收藏" />
      <FavoritesReader />
    </>
  )
}
