import type { Metadata } from 'next'
import { FavoritesReader } from '@/components/favorites/favorites-reader'
import { MobileHeader } from '@/components/shell/nav'

export const metadata: Metadata = { title: '我的收藏' }

export default function FavoritesPage() {
  return (
    <>
      <MobileHeader title="我的收藏" />
      <FavoritesReader />
    </>
  )
}
