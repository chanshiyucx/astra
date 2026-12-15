'use client'

import dynamic from 'next/dynamic'
import { useEffect } from 'react'
import { useLessonExplain } from '@/components/explain/use-explanations'
import { useFavoritesContext } from '@/components/favorites/favorites-provider'
import { SentenceMarks } from '@/components/lesson/sentence-marks'
import { Transcript } from '@/components/lesson/transcript'
import { useLessonPlayback } from '@/components/lesson/use-lesson-playback'
import { ImmersiveOverlay } from '@/components/player/immersive-overlay'
import { PlayerBar } from '@/components/player/player-bar'
import { ReaderScroll } from '@/components/player/reader-scroll'
import { ReturnToCurrent } from '@/components/player/return-to-current'
import { usePlayerKeys } from '@/components/player/use-player'
import { MobileHeader } from '@/components/shell/nav'
import { scrollBehavior } from '@/lib/dom'
import type { ReaderLesson } from '@/lib/schema'
import type { SentenceMark } from '@/lib/sentence-marks'
import { placeRecords } from '@/lib/sentence-records'

const EMPTY_FAVORITES: ReadonlySet<number> = new Set()

const ExplainPanel = dynamic(
  () =>
    import('@/components/explain/explain-panel').then((m) => m.ExplainPanel),
  { ssr: false },
)

type Props = {
  lessonId: string
  lesson: ReaderLesson
  title: string
  audioSrc: string
}

export function LessonReader({ lessonId, lesson, title, audioSrc }: Props) {
  const {
    player,
    scroll,
    active,
    currentId,
    spanIndex,
    seek,
    playSentence,
    loopSentences,
    pickSentence,
  } = useLessonPlayback(lessonId, lesson)
  const { scrollRef } = scroll
  const { audioRef, controls, loopState } = player

  const { favorites, status, toggle } = useFavoritesContext()
  const lessonFavorites = favorites.lessons[lessonId]
  const favoriteIds: ReadonlySet<number> = lessonFavorites?.length
    ? new Set(placeRecords(lessonFavorites, lesson.sentences).keys())
    : EMPTY_FAVORITES
  const favoritesEnabled = status === 'ready'
  const toggleFavorites = (ids: number[]) =>
    void toggle(lessonId, lesson.sentences, ids)

  const explain = useLessonExplain(lessonId, lesson.sentences)
  usePlayerKeys({
    ...controls,
    toggleFavorite: () => {
      if (currentId !== undefined) toggleFavorites([currentId])
    },
    explain: () => {
      if (currentId !== undefined && explain.canOpen(currentId)) {
        explain.explain(currentId)
      }
    },
    escape: () => {
      if (loopState.loop?.kind === 'range' || loopState.pick) {
        controls.exitRange()
      } else if (explain.panel) {
        explain.close()
      } else {
        return false
      }
      return true
    },
  })

  const { panel } = explain
  const openId = panel?.sentence.id
  // Keep the explained sentence in view after the panel resizes the reader.
  useEffect(() => {
    if (openId === undefined) return
    const root = scrollRef.current
    const el = root?.querySelector(`[data-sentence="${openId}"]`)
    if (!root || !el) return
    const box = root.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    if (rect.top < box.top + 16 || rect.bottom > box.bottom - 16) {
      el.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
    }
  }, [openId, scrollRef])

  const sentenceMarks: SentenceMark[] = lesson.sentences.flatMap((s) => {
    const explained = explain.explained.has(s.id)
    return s.start !== null && (explained || favoriteIds.has(s.id))
      ? [{ id: s.id, start: s.start, text: s.text, explained }]
      : []
  })
  const pickMark = (mark: SentenceMark) => {
    seek(mark.start)
    scrollRef.current
      ?.querySelector(`[data-sentence="${mark.id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
  }

  return (
    <>
      <MobileHeader title={title} />
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto] xl:grid-rows-[minmax(0,1fr)_auto]">
        <div className="relative flex min-h-0 flex-col xl:col-start-1 xl:row-start-1">
          <ReaderScroll
            ref={scrollRef}
            onManualScroll={scroll.onManualScroll}
            className="pt-6"
          >
            <h1 className="mb-6 text-2xl/tight font-extrabold text-balance select-none max-md:hidden lg:mb-8 lg:text-3xl/tight immersive:hidden">
              {title}
            </h1>
            <Transcript
              lesson={lesson}
              spanIndex={spanIndex}
              currentSentence={active?.sentence ?? -1}
              currentWord={active?.word ?? -1}
              loopState={loopState}
              favorites={favoriteIds}
              onWordClick={(ms) => seek(ms, { play: true })}
              onLoopSelection={loopSentences}
              onPickSentence={pickSentence}
              onFavoriteSelection={favoritesEnabled ? toggleFavorites : null}
              explained={explain.explained}
              explaining={openId ?? null}
              canExplain={explain.canOpen}
              onExplain={explain.explain}
            />
          </ReaderScroll>
          <ReturnToCurrent
            scrollRef={scrollRef}
            position={active?.span ?? null}
            find={scroll.findCurrent}
            onReturn={scroll.resetManualScroll}
          />
          <SentenceMarks
            marks={sentenceMarks}
            duration={lesson.duration}
            currentSentence={active?.sentence ?? -1}
            onPick={pickMark}
          />
        </div>
        {panel && (
          <ExplainPanel
            className="row-start-2 xl:col-start-2 xl:row-span-2 xl:row-start-1"
            explain={panel}
            favorite={favoriteIds.has(panel.sentence.id)}
            onFavorite={
              favoritesEnabled
                ? () => toggleFavorites([panel.sentence.id])
                : null
            }
            onPlay={() => playSentence(panel.sentence.id)}
            onLoop={() => loopSentences(panel.sentence.id, panel.sentence.id)}
          />
        )}
        <div className="row-start-3 xl:col-start-1 xl:row-start-2 immersive:hidden">
          <PlayerBar {...player} />
        </div>
      </div>
      <ImmersiveOverlay playing={player.playing} loopState={loopState} />
      <audio ref={audioRef} src={audioSrc} preload="metadata" />
    </>
  )
}
