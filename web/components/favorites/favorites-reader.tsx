'use client'

import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { FavoritesPlayer } from '@/components/favorites/favorites-player'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { ReaderSkeleton } from '@/components/player/reader-skeleton'
import { buildPlaylist, playlistSignature } from '@/lib/favorites/playlist'
import { useProgressLoaded } from '@/lib/progress/local'

export function FavoritesReader() {
  const { status } = useFavoritesContext()
  if (status === 'off') {
    return <Notice>这个网站没有开启收藏。</Notice>
  }
  if (status === 'error') {
    return <Notice>收藏没有加载出来，请刷新再试。</Notice>
  }
  return status === 'ready' ? <FavoritesPlaylist /> : <ReaderSkeleton />
}

function FavoritesPlaylist() {
  const { loadLessons, groups, kept, toggle } = useFavoritesContext()
  const loaded = useProgressLoaded()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const load = useEffectEvent(loadLessons)

  // Refetch when the route becomes visible again.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    load(signal).catch((error: unknown) => {
      if (!signal.aborted) {
        console.error(error)
        setFailed(true)
      }
    })
    return () => controller.abort()
  }, [attempt])

  if (failed) {
    return (
      <Notice>
        <p role="alert">收藏没有加载出来。</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false)
            setAttempt((n) => n + 1)
          }}
          className="mt-3 rounded-lg px-3 py-1.5 font-medium text-accent hover:bg-overlay"
        >
          重试
        </button>
      </Notice>
    )
  }
  if (!groups || !loaded) {
    return <ReaderSkeleton />
  }
  const { items, sections } = buildPlaylist(groups)
  if (items.length === 0) {
    return (
      <Notice>
        还没有收藏的句子。在课文里选中句子点「收藏」，或在播放时按 F。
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

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-subtle">
      <div>{children}</div>
    </div>
  )
}
