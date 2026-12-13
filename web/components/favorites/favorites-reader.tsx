'use client'

import { FavoritesPlayer } from '@/components/favorites/favorites-player'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { ReaderSkeleton } from '@/components/player/reader-skeleton'
import { Notice } from '@/components/shell/notice'
import { buildPlaylist, playlistSignature } from '@/lib/favorites/playlist'
import { useProgressLoaded } from '@/lib/progress/local'

export function FavoritesReader() {
  const { status, groups, kept, toggle, playlistFailed, retryPlaylist } =
    useFavoritesContext()
  const loaded = useProgressLoaded()
  if (status === 'off') {
    return <Notice>Favorites aren’t enabled on this site.</Notice>
  }
  if (playlistFailed && !groups?.length) {
    return (
      <Notice action={{ label: 'Try again', onClick: retryPlaylist }}>
        <p role="alert">Couldn’t load your favorites.</p>
      </Notice>
    )
  }
  if (!groups || !loaded) {
    return <ReaderSkeleton withTitle />
  }
  const { items, sections } = buildPlaylist(groups)
  if (items.length === 0) {
    return (
      <Notice>
        No favorites yet. Select a sentence in a lesson and choose Favorite, or
        press F while it plays.
      </Notice>
    )
  }

  return (
    <FavoritesPlayer
      key={playlistSignature(groups)}
      sections={sections}
      items={items}
      kept={kept}
      onToggle={(lesson, ids) => toggle(lesson.id, lesson.sentences, ids)}
    />
  )
}
