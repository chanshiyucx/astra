'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { FavoritesPlayer } from '@/components/favorites/favorites-player'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { ReaderSkeleton } from '@/components/player/reader-skeleton'
import { Notice } from '@/components/shell/notice'
import { isUnauthorized } from '@/lib/api-client'
import { buildPlaylist, playlistSignature } from '@/lib/favorites/playlist'
import { useProgressLoaded } from '@/lib/progress/local'

export function FavoritesReader() {
  const { status } = useFavoritesContext()
  if (status === 'off') {
    return <Notice>Favorites aren’t enabled on this site.</Notice>
  }
  if (status === 'error') {
    return <Notice>Couldn’t load your favorites. Refresh to try again.</Notice>
  }
  return status === 'ready' ? (
    <FavoritesPlaylist />
  ) : (
    <ReaderSkeleton withTitle />
  )
}

function FavoritesPlaylist() {
  const { loadLessons, groups, kept, toggle } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const load = useEffectEvent(loadLessons)
  const onLoadError = useEffectEvent((error: unknown) => {
    if (isUnauthorized(error)) return
    console.error(error)
    if (!groups?.length) setFailed(true)
  })

  // Refetch when the route becomes visible again.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    load(signal).catch((error: unknown) => {
      if (!signal.aborted) onLoadError(error)
    })
    return () => controller.abort()
  }, [attempt])

  if (failed) {
    return (
      <Notice
        action={{
          label: 'Try again',
          onClick: () => {
            setFailed(false)
            setAttempt((n) => n + 1)
          },
        }}
      >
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
