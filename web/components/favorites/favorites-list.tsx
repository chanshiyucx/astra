'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { StarRegular } from '@mingcute/react/core-regular/star'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Fragment, useState, type MouseEvent, type RefObject } from 'react'
import { ExplainMark } from '@/components/explain/explain-mark'
import { phraseRanges } from '@/components/explain/phrase'
import { useExplanations } from '@/components/explain/use-explanations'
import { CurrentWord } from '@/components/player/current-word'
import { SelectionActions } from '@/components/player/selection-actions'
import { SentenceText } from '@/components/player/sentence-text'
import { useSentenceSelection } from '@/components/player/use-sentence-selection'
import { cn } from '@/lib/cn'
import { closestTarget } from '@/lib/dom'
import type { FavoriteLesson, FavoriteSentence } from '@/lib/favorites/model'
import {
  favoriteGroupId,
  type FavoriteItem,
  type FavoriteSection,
} from '@/lib/favorites/playlist'
import { loopMarks, type LoopState } from '@/lib/playback'
import { lessonHref } from '@/lib/routes'

const ExplanationCard = dynamic(
  () =>
    import('@/components/explain/explanation-card').then(
      (m) => m.ExplanationCard,
    ),
  { ssr: false },
)

type Props = {
  dismissRef: RefObject<(() => void) | null>
  listRef: RefObject<HTMLDivElement | null>
  sections: FavoriteSection[]
  items: FavoriteItem[]
  kept: Set<FavoriteSentence>
  cur: number | null
  word: number
  loopState: LoopState
  onPick: (index: number, ms?: number) => void
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
  onLoopSelection: (first: number, last: number) => void
  /** Takes the clicks while the ends of an A–B loop are being chosen. */
  onPickEnd: (index: number) => void
}

export function FavoritesList({
  listRef,
  dismissRef,
  sections,
  items,
  kept,
  cur,
  word,
  loopState,
  onPick,
  onToggle,
  onLoopSelection,
  onPickEnd,
}: Props) {
  const selection = useSentenceSelection(listRef)
  const {
    lessons: explanations,
    canExplain,
    explain,
    remove,
    clearError,
    requestFor,
  } = useExplanations(sections.map((s) => s.lesson.id))
  const [expanded, setExpanded] = useState<FavoriteSentence | null>(null)
  const explanationOf = (item: FavoriteItem) =>
    explanations[item.lesson.id]?.get(item.sentence.id)

  const explainItem = (index: number) => {
    const item = items[index]
    clearError(item.lesson.id, item.sentence.id)
    setExpanded(item.sentence)
    if (!explanationOf(item)) {
      void explain(item.lesson.id, item.lesson.sentences, item.sentence.id)
    }
  }
  // Marks only show on explained rows, so a row is open exactly while expanded.
  const toggleExplain = (index: number) => {
    if (expanded === items[index].sentence) setExpanded(null)
    else explainItem(index)
  }
  const selectedItem =
    selection?.ids.length === 1 ? items[selection.ids[0]] : undefined
  const selectionKept =
    selection?.ids.every((i) => kept.has(items[i].sentence)) ?? false

  const toggleSelection = (indexes: number[]) => {
    const todo = indexes
      .map((i) => items[i])
      .filter((it) => kept.has(it.sentence) === selectionKept)
    for (const [lesson, list] of Map.groupBy(todo, (it) => it.lesson)) {
      void onToggle(
        lesson,
        list.map((it) => it.sentence.id),
      )
    }
  }

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const row = closestTarget(e.target, '[data-row]')
    if (
      !row ||
      !document.getSelection()?.isCollapsed ||
      closestTarget(e.target, 'a, button')
    ) {
      return
    }
    const index = Number(row.dataset.row)
    if (loopState.pick) {
      onPickEnd(index)
      return
    }
    const word = closestTarget(e.target, '[data-start]')
    onPick(index, word ? Number(word.dataset.start) : undefined)
  }

  return (
    <div ref={listRef} onClick={onClick} className="relative">
      <CurrentWord
        value={cur === null ? -1 : Math.max(word, items[cur].words[0] ?? 0)}
      >
        {sections.map(({ lesson: group, start }) => (
          <section
            key={group.id}
            id={favoriteGroupId(group.id)}
            className="scroll-mt-2"
          >
            <h2 className="mt-8 mb-2 flex items-center gap-2.5 text-sm font-normal text-subtle select-none">
              <Link
                href={lessonHref(group.id)}
                className="group/heading flex min-w-0 items-baseline gap-2.5 rounded-sm transition-colors hover:text-accent"
              >
                {group.number && (
                  <span className="font-mono text-2xs">{group.number}</span>
                )}
                <span className="truncate italic decoration-accent/50 underline-offset-4 group-hover/heading:underline">
                  {group.title}
                </span>
              </Link>
              <span className="h-px flex-1 bg-highlight-med" />
            </h2>
            {group.sentences.map((sentence, offset) => {
              const index = start + offset
              const isKept = kept.has(sentence)
              const entry = explanations[group.id]?.get(sentence.id)
              const request = requestFor(group.id, sentence.id)
              const open =
                expanded === sentence &&
                (entry !== undefined || request !== undefined)
              return (
                <Fragment key={sentence.id}>
                  <div
                    data-row={index}
                    className={cn(
                      'group relative -mx-3 flex cursor-pointer items-start gap-1.5 px-3 py-1.5 transition-opacity duration-200',
                      !isKept && 'opacity-45',
                    )}
                  >
                    <KeepToggle
                      kept={isKept}
                      onClick={() => void onToggle(group, [sentence.id])}
                    />
                    <div className="prose max-w-none flex-1 prose-rosepine prose-p:my-0 prose-p:leading-reading">
                      <p>
                        <SentenceText
                          sentence={sentence}
                          mark={index}
                          active={index === cur}
                          favorite={false}
                          phrases={phraseRanges(entry)}
                          {...loopMarks(loopState, index)}
                        />
                        {entry && (
                          <ExplainMark
                            active={open}
                            value={index}
                            onClick={toggleExplain}
                          />
                        )}
                      </p>
                    </div>
                  </div>
                  {open && (
                    <ExplanationCard
                      dismissRef={dismissRef}
                      entry={entry}
                      request={request}
                      canExplain={canExplain}
                      // Retrying after a failed regenerate regenerates again.
                      onExplain={() =>
                        explain(group.id, group.sentences, sentence.id, !!entry)
                      }
                      onDelete={() =>
                        entry && remove(group.id, sentence.id, entry)
                      }
                      onDismiss={() => setExpanded(null)}
                    />
                  )}
                </Fragment>
              )
            })}
          </section>
        ))}
      </CurrentWord>

      {selection && (
        <SelectionActions
          menu={selection}
          allFavorited={selectionKept}
          onLoop={() => onLoopSelection(selection.first, selection.last)}
          onFavorite={() => toggleSelection(selection.ids)}
          onExplain={
            selectedItem && (canExplain || explanationOf(selectedItem))
              ? () => explainItem(selection.ids[0])
              : null
          }
        />
      )}
    </div>
  )
}

/** Removes a favorite, or restores one removed on this visit. */
function KeepToggle({ kept, onClick }: { kept: boolean; onClick: () => void }) {
  const label = kept ? 'Remove favorite' : 'Restore favorite'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        '-ml-1.5 grid h-7.5 w-7 shrink-0 place-items-center rounded-lg text-gold transition hover:bg-overlay motion-safe:active:scale-90',
        'md:absolute md:top-1.5 md:-left-6 md:ml-0 md:duration-200 md:ease-out md:motion-reduce:transition-none',
        kept &&
          'md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:group-hover:opacity-100 md:[@media(hover:hover)]:focus-visible:opacity-100',
      )}
    >
      {kept ? (
        <StarFilled
          size={16}
          aria-hidden
          className="origin-center md:scale-85 md:transition-transform md:duration-200 md:ease-out md:group-focus-within:scale-100 md:group-hover:scale-100 md:motion-reduce:transition-none"
        />
      ) : (
        <StarRegular size={16} aria-hidden />
      )}
    </button>
  )
}
