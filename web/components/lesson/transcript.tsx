'use client'

import { Fragment, useRef, type MouseEvent } from 'react'
import { ExplainMark } from '@/components/explain/explain-mark'
import { phraseRanges } from '@/components/explain/phrase'
import { CurrentWord } from '@/components/player/current-word'
import { SelectionActions } from '@/components/player/selection-actions'
import { SentenceText } from '@/components/player/sentence-text'
import { useSentenceSelection } from '@/components/player/use-sentence-selection'
import { closestTarget } from '@/lib/dom'
import type { ExplanationEntry } from '@/lib/explain/model'
import { loopMarks, type LoopState } from '@/lib/playback'
import type { ReaderLesson } from '@/lib/schema'

type Props = {
  lesson: ReaderLesson
  spanIndex: Map<number, number>
  currentSentence: number
  currentWord: number
  loopState: LoopState
  favorites: ReadonlySet<number>
  onWordClick: (ms: number) => void
  onLoopSelection: (firstId: number, lastId: number) => void
  /** Takes the clicks while the ends of an A–B loop are being chosen. */
  onPickSentence: (id: number) => void
  onFavoriteSelection: ((ids: number[]) => void) | null
  explained: ReadonlyMap<number, ExplanationEntry>
  explaining: number | null
  canExplain: (id: number) => boolean
  onExplain: (id: number) => void
}

export function Transcript({
  lesson,
  spanIndex,
  currentSentence,
  currentWord,
  loopState,
  favorites,
  onWordClick,
  onLoopSelection,
  onPickSentence,
  onFavoriteSelection,
  explained,
  explaining,
  canExplain,
  onExplain,
}: Props) {
  const sentences = new Map(lesson.sentences.map((s) => [s.id, s]))
  const boxRef = useRef<HTMLDivElement>(null)
  const selection = useSentenceSelection(boxRef)

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!document.getSelection()?.isCollapsed) {
      return
    }
    if (closestTarget(e.target, 'a, button')) {
      return
    }
    if (loopState.pick) {
      const sentence = closestTarget(e.target, '[data-sentence]')
      if (sentence) onPickSentence(Number(sentence.dataset.sentence))
      return
    }
    const word = closestTarget(e.target, '[data-start]')
    if (word) {
      onWordClick(Number(word.dataset.start))
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <div
        onClick={onClick}
        className="prose max-w-none prose-rosepine prose-p:leading-reading prose-p:text-pretty"
      >
        <CurrentWord value={currentWord}>
          {lesson.paragraphs.map((p) =>
            p.marker ? (
              <p
                key={p.id}
                className="flex items-center gap-3.5 text-xs text-subtle italic select-none before:h-px before:flex-1 before:bg-linear-to-l before:from-highlight-med before:to-transparent after:h-px after:flex-1 after:bg-linear-to-r after:from-highlight-med after:to-transparent"
              >
                {p.sentenceIds
                  .map((id) => unbracket(sentences.get(id)!.text))
                  .join(' ')}
              </p>
            ) : (
              <p key={p.id}>
                {p.sentenceIds.map((id, i) => (
                  <Fragment key={id}>
                    {i > 0 && ' '}
                    <SentenceText
                      sentence={sentences.get(id)!}
                      active={id === currentSentence}
                      favorite={favorites.has(id)}
                      focused={id === explaining}
                      phrases={phraseRanges(explained.get(id))}
                      {...loopMarks(loopState, spanIndex.get(id) ?? -1)}
                    />
                    {explained.has(id) && (
                      <ExplainMark
                        active={id === explaining}
                        value={id}
                        onClick={onExplain}
                      />
                    )}
                  </Fragment>
                ))}
              </p>
            ),
          )}
        </CurrentWord>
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
          onExplain={
            selection.ids.length === 1 && canExplain(selection.first)
              ? () => onExplain(selection.first)
              : null
          }
        />
      )}
    </div>
  )
}

function unbracket(text: string): string {
  return text.replace(/^\[\s*|\s*\]$/g, '')
}
