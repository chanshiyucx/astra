'use client'

import { Fragment, useRef, type MouseEvent } from 'react'
import {
  SelectionActions,
  useSentenceSelection,
} from '@/components/player/selection-actions'
import { SentenceText } from '@/components/player/sentence-text'
import { loopMarks, type LoopState } from '@/lib/playback'
import type { ReaderLesson } from '@/lib/schema'

type Props = {
  lesson: ReaderLesson
  spanIndex: Map<number, number>
  currentSentence: number
  currentWord: number
  loop: LoopState
  favorites: Set<number>
  onWordClick: (ms: number) => void
  onLoopSelection: (firstId: number, lastId: number) => void
  onFavoriteSelection: ((ids: number[]) => void) | null
}

export function Transcript({
  lesson,
  spanIndex,
  currentSentence,
  currentWord,
  loop,
  favorites,
  onWordClick,
  onLoopSelection,
  onFavoriteSelection,
}: Props) {
  const sentences = new Map(lesson.sentences.map((s) => [s.id, s]))
  const boxRef = useRef<HTMLDivElement>(null)
  const selection = useSentenceSelection(boxRef)

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!document.getSelection()?.isCollapsed) {
      return
    }
    const word =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>('[data-start]')
        : null
    if (word) {
      onWordClick(Number(word.dataset.start))
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <div
        lang="en"
        onClick={onClick}
        className="prose max-w-none prose-rosepine prose-p:leading-[1.85] prose-p:text-pretty"
      >
        {lesson.paragraphs.map((p) =>
          p.marker ? (
            <p
              key={p.id}
              className="flex items-center gap-3.5 text-[13px] text-subtle italic before:h-px before:flex-1 before:bg-linear-to-l before:from-highlight-med before:to-transparent after:h-px after:flex-1 after:bg-linear-to-r after:from-highlight-med after:to-transparent"
            >
              {p.sentenceIds
                .map((id) =>
                  sentences.get(id)!.text.replace(/^\[\s*|\s*\]$/g, ''),
                )
                .join(' ')}
            </p>
          ) : (
            <p key={p.id}>
              {p.sentenceIds.map((id, i) => (
                <Fragment key={id}>
                  {i > 0 && ' '}
                  <SentenceText
                    sentence={sentences.get(id)!}
                    currentWord={id === currentSentence ? currentWord : -1}
                    favorite={favorites.has(id)}
                    {...loopMarks(loop, spanIndex.get(id) ?? -1)}
                  />
                </Fragment>
              ))}
            </p>
          ),
        )}
      </div>

      {selection && (
        <SelectionActions
          menu={selection}
          allFavorited={selection.ids.every((id) => favorites.has(id))}
          onLoop={() => onLoopSelection(selection.first, selection.last)}
          onFavorite={
            onFavoriteSelection
              ? () => onFavoriteSelection(selection.ids)
              : null
          }
        />
      )}
    </div>
  )
}
