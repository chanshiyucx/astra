'use client'

import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { FavoritesPlayer } from '@/components/favorites/favorites-player'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { TokenUnlock } from '@/components/favorites/token-unlock'
import { ReaderSkeleton } from '@/components/player/reader-skeleton'
import { placeFavorites, type FavoriteLesson } from '@/lib/favorites/model'
import {
  buildPlaylist,
  playlistSignature,
  sameFavoriteLessons,
} from '@/lib/favorites/playlist'
import { useProgressLoaded } from '@/lib/progress'
import type { Sentence } from '@/lib/schema'

export function FavoritesReader() {
  const { status, tryToken } = useFavoritesContext()
  if (status === 'off') {
    return <Notice>这个网站没有开启收藏。</Notice>
  }
  if (status === 'locked') {
    return (
      <div className="flex flex-1 items-center justify-center px-6 pb-16">
        <TokenUnlock onSubmit={tryToken} />
      </div>
    )
  }
  if (status === 'error') {
    return <Notice>收藏没有加载出来，请刷新再试。</Notice>
  }
  return status === 'ready' ? <FavoritesPlaylist /> : <ReaderSkeleton />
}

type PlaylistState =
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; groups: FavoriteLesson[] }

function FavoritesPlaylist() {
  const { loadLessons, favorites, toggle } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [playlist, setPlaylist] = useState<PlaylistState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const load = useEffectEvent(loadLessons)

  // Refetch when the route becomes visible again.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    load(signal).then(
      (groups) => {
        if (groups && !signal.aborted) {
          setPlaylist((prev) =>
            prev.status === 'ready' && sameFavoriteLessons(prev.groups, groups)
              ? prev
              : { status: 'ready', groups },
          )
        }
      },
      (error: unknown) => {
        if (!signal.aborted) {
          console.error(error)
          setPlaylist({ status: 'failed' })
        }
      },
    )
    return () => controller.abort()
  }, [attempt])

  if (playlist.status === 'failed') {
    return (
      <Notice>
        <p role="alert">收藏没有加载出来。</p>
        <button
          type="button"
          onClick={() => {
            setPlaylist({ status: 'loading' })
            setAttempt((n) => n + 1)
          }}
          className="mt-3 rounded-lg px-3 py-1.5 font-medium text-accent hover:bg-overlay"
        >
          重试
        </button>
      </Notice>
    )
  }
  if (playlist.status !== 'ready' || !loaded) {
    return <ReaderSkeleton />
  }
  const { groups } = playlist
  const { items, sections } = buildPlaylist(groups)
  if (items.length === 0) {
    return (
      <Notice>
        还没有收藏的句子。在课文里选中句子点「收藏」，或在播放时按 F。
      </Notice>
    )
  }

  // Keep removed rows available for undo.
  const kept = new Set<Sentence>()
  for (const g of groups) {
    const placed = placeFavorites(favorites.lessons[g.id] ?? [], g.sentences)
    g.sentences.forEach((s) => placed.has(s.id) && kept.add(s))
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

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-subtle">
      <div>{children}</div>
    </div>
  )
}
