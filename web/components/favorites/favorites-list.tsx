'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { StarRegular } from '@mingcute/react/core-regular/star'
import type { Route } from 'next'
import Link from 'next/link'
import type { MouseEvent, RefObject } from 'react'
import {
  SelectionActions,
  useSentenceSelection,
} from '@/components/player/selection-actions'
import { SentenceText } from '@/components/player/sentence-text'
import { cn } from '@/lib/cn'
import type { FavoriteLesson } from '@/lib/favorites/model'
import {
  favoriteGroupId,
  type FavoriteItem,
  type FavoriteSection,
} from '@/lib/favorites/playlist'
import { loopMarks, type LoopState } from '@/lib/playback'
import type { Sentence } from '@/lib/schema'

type Props = {
  listRef: RefObject<HTMLDivElement | null>
  sections: FavoriteSection[]
  items: FavoriteItem[]
  kept: Set<Sentence>
  cur: number | null
  word: number
  loopState: LoopState
  onPick: (index: number, ms?: number) => void
  onToggle: (lesson: FavoriteLesson, ids: number[]) => Promise<void>
  onLoopSelection: (first: number, last: number) => void
}

export function FavoritesList({
  listRef,
  sections,
  items,
  kept,
  cur,
  word,
  loopState,
  onPick,
  onToggle,
  onLoopSelection,
}: Props) {
  const selection = useSentenceSelection(listRef)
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
    if (
      !document.getSelection()?.isCollapsed ||
      !(e.target instanceof Element) ||
      e.target.closest('a, button')
    ) {
      return
    }
    const row = e.target.closest<HTMLElement>('[data-row]')
    if (!row) {
      return
    }
    const wordEl = e.target.closest<HTMLElement>('[data-start]')
    onPick(
      Number(row.dataset.row),
      wordEl ? Number(wordEl.dataset.start) : undefined,
    )
  }

  return (
    <div ref={listRef} onClick={onClick} className="relative">
      {sections.map(({ lesson: group, start }) => (
        <section
          key={group.id}
          id={favoriteGroupId(group.id)}
          className="scroll-mt-2"
        >
          <h2 className="mt-8 mb-2 flex items-center gap-2.5 text-sm font-normal text-subtle">
            <Link
              href={`/lessons/${group.id}` as Route}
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
            return (
              <div
                key={sentence.id}
                data-row={index}
                className={cn(
                  'group relative -mx-3 flex cursor-pointer items-start gap-1.5 rounded-xl px-3 py-1.5 transition-[background-color,opacity] duration-200 hover:bg-highlight-low/70',
                  !isKept && 'opacity-45',
                )}
              >
                <button
                  type="button"
                  onClick={() => void onToggle(group, [sentence.id])}
                  aria-label={isKept ? 'Remove favorite' : 'Restore favorite'}
                  title={isKept ? 'Remove favorite' : 'Restore favorite'}
                  className={cn(
                    '-ml-1.5 grid h-7.5 w-7 shrink-0 place-items-center rounded-lg text-gold transition hover:bg-overlay motion-safe:active:scale-90',
                    'md:absolute md:top-1.5 md:-left-6 md:ml-0 md:duration-200 md:ease-out md:motion-reduce:transition-none',
                    isKept &&
                      'md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:group-hover:opacity-100 md:[@media(hover:hover)]:focus-visible:opacity-100',
                  )}
                >
                  {isKept ? (
                    <StarFilled
                      size={16}
                      aria-hidden
                      className="origin-center md:scale-85 md:transition-transform md:duration-200 md:ease-out md:group-focus-within:scale-100 md:group-hover:scale-100 md:motion-reduce:transition-none"
                    />
                  ) : (
                    <StarRegular size={16} aria-hidden />
                  )}
                </button>
                <div className="prose max-w-none flex-1 prose-rosepine prose-p:my-0 prose-p:leading-reading">
                  <p>
                    <SentenceText
                      sentence={sentence}
                      mark={index}
                      currentWord={
                        index === cur
                          ? Math.max(word, items[index].words[0] ?? 0)
                          : -1
                      }
                      favorite={false}
                      {...loopMarks(loopState, index)}
                    />
                  </p>
                </div>
              </div>
            )
          })}
        </section>
      ))}

      {selection && (
        <SelectionActions
          menu={selection}
          allFavorited={selectionKept}
          onLoop={() => onLoopSelection(selection.first, selection.last)}
          onFavorite={() => toggleSelection(selection.ids)}
        />
      )}
    </div>
  )
}
