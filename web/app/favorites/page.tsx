import type { Metadata } from 'next'
import { FavoritesReader } from '@/components/favorites/favorites-reader'
import { MobileHeader } from '@/components/shell/nav'

export const metadata: Metadata = { title: 'Favorites' }

export default function FavoritesPage() {
  return (
    <>
      <MobileHeader title="Favorites" />
      <FavoritesReader />
    </>
  )
}
