'use client'

import { useFavoritesExplain } from '@/components/explain/use-explanations'
import { FavoritesList } from '@/components/favorites/favorites-list'
import { useFavoritesPlayback } from '@/components/favorites/use-favorites-playback'
import { ImmersiveOverlay } from '@/components/player/immersive-overlay'
import { ReaderScroll } from '@/components/player/reader-scroll'
import { ReturnToCurrent } from '@/components/player/return-to-current'
import { SegmentedPlayerBar } from '@/components/player/segmented-player-bar'
import { usePlayerKeys } from '@/components/player/use-player'
import type { FavoriteLesson, FavoriteSentence } from '@/lib/favorites/model'
import type { FavoriteItem, FavoriteSection } from '@/lib/favorites/playlist'
import { count } from '@/lib/plural'

type Props = {
  sections: FavoriteSection[]
  items: FavoriteItem[]
  kept: Set<FavoriteSentence>
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
}

export function FavoritesPlayer({ sections, items, kept, onToggle }: Props) {
  const {
    cur,
    word,
    audioRef,
    listRef,
    playing,
    loopState,
    controls,
    go,
    loopSelection,
    pickEnd,
    dismissRange,
    scrollRef,
    findCurrentSentence,
    onManualScroll,
    resetManualScroll,
  } = useFavoritesPlayback(items)

  const explanation = useFavoritesExplain(sections, items)

  usePlayerKeys({
    ...controls,
    toggleFavorite: () => {
      if (cur !== null) {
        void onToggle(items[cur].lesson, [items[cur].sentence.id])
      }
    },
    explain: () => {
      if (cur !== null && explanation.canOpen(items[cur])) explanation.show(cur)
    },
    escape: () => {
      if (dismissRange()) return true
      if (explanation.card) {
        explanation.close()
        return true
      }
      return false
    },
  })

  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ReaderScroll
          ref={scrollRef}
          onManualScroll={onManualScroll}
          className="pt-2"
        >
          <h1 className="flex items-baseline gap-3 text-2xl/tight font-extrabold select-none max-md:hidden lg:text-3xl/tight immersive:hidden">
            Favorites
            <span className="font-mono text-sm font-normal text-subtle">
              {count(kept.size, 'sentence')}
            </span>
          </h1>
          <FavoritesList
            listRef={listRef}
            sections={sections}
            items={items}
            kept={kept}
            cur={cur}
            word={word}
            loopState={loopState}
            explanation={explanation}
            onPick={(i, targetMs) => go(i, { targetMs })}
            onToggle={onToggle}
            onLoopSelection={loopSelection}
            onPickEnd={pickEnd}
          />
        </ReaderScroll>
        <ReturnToCurrent
          scrollRef={scrollRef}
          position={cur}
          find={findCurrentSentence}
          onReturn={resetManualScroll}
        />
      </div>

      <SegmentedPlayerBar
        total={items.length}
        current={cur}
        playing={playing}
        loopState={loopState}
        controls={controls}
        onPick={go}
      />
      <ImmersiveOverlay playing={playing} loopState={loopState} />
      <audio ref={audioRef} preload="none" />
    </>
  )
}
