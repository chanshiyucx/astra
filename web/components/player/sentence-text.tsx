'use client'

import { Fragment, memo, use, type ReactNode } from 'react'
import {
  highlightPhrases,
  PHRASE_UNDERLAY,
  PHRASE_UNDERLAY_ON_FAVORITE,
} from '@/components/explain/phrase'
import { cn } from '@/lib/cn'
import type { ReaderSentence } from '@/lib/schema'
import { CurrentWord } from './current-word'

function Flag({ label, pending }: { label: 'A' | 'B'; pending?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block rounded-sm px-1 align-[0.15em] font-mono text-3xs/4 font-bold not-italic select-none',
        label === 'A' ? 'mr-1' : 'ml-1',
        pending
          ? 'text-accent ring-1 ring-accent ring-inset'
          : 'bg-accent text-surface dark:text-base',
      )}
    >
      {label}
    </span>
  )
}

// React Compiler does not memoize individual list items.
export const SentenceText = memo(function SentenceText({
  sentence,
  mark,
  active,
  picking = false,
  dimmed = false,
  favorite,
  focused = false,
  phrases,
  flagA,
  flagB,
}: {
  sentence: ReaderSentence
  mark?: number
  active: boolean
  /** The whole sentence is the target, not the word under the pointer. */
  picking?: boolean
  dimmed?: boolean
  favorite: boolean
  focused?: boolean
  phrases?: readonly (readonly [number, number])[]
  flagA: 'set' | 'pending' | null
  flagB: boolean
}) {
  const currentWord = active ? use(CurrentWord) : -1
  const { text, words } = sentence
  const underlay = favorite ? PHRASE_UNDERLAY_ON_FAVORITE : PHRASE_UNDERLAY
  const slice = (from: number, to: number) =>
    highlightPhrases(text, phrases, { from, to, underlay })
  const parts: ReactNode[] = []
  let cursor = 0
  words.forEach((w, i) => {
    if (w.charStart > cursor) {
      parts.push(
        <Fragment key={`g${cursor}`}>{slice(cursor, w.charStart)}</Fragment>,
      )
    }
    const label = slice(w.charStart, w.charEnd)
    if (w.start === null) {
      parts.push(<Fragment key={w.charStart}>{label}</Fragment>)
    } else {
      const current = i === currentWord
      parts.push(
        <span
          key={w.charStart}
          data-start={w.start}
          data-current={current || undefined}
          className={cn(
            'cursor-pointer rounded-sm transition-[background-color,box-shadow] duration-100',
            current
              ? 'bg-accent/30 shadow-underline ring-2 ring-accent/30 duration-75'
              : !picking &&
                  'hover:bg-accent/12 hover:ring-2 hover:ring-accent/12',
          )}
        >
          {label}
        </span>,
      )
    }
    cursor = w.charEnd
  })
  if (cursor < text.length) {
    parts.push(
      <Fragment key={`g${cursor}`}>{slice(cursor, text.length)}</Fragment>,
    )
  }

  return (
    <span
      data-picking={picking || undefined}
      data-sentence={
        sentence.start === null ? undefined : (mark ?? sentence.id)
      }
      className={cn(
        '-mx-1 rounded-md box-decoration-clone px-1 py-0.75 transition-[background-color,opacity] duration-200',
        currentWord >= 0 && 'bg-overlay',
        picking && 'cursor-pointer select-none hover:bg-accent/12',
        focused && 'bg-iris/14 dark:bg-iris/18',
        dimmed && 'opacity-40 hover:opacity-75',
        favorite &&
          'bg-linear-to-b from-transparent from-55% to-gold/35 to-55% dark:to-gold/50',
      )}
    >
      {flagA && <Flag label="A" pending={flagA === 'pending'} />}
      {parts}
      {flagB && <Flag label="B" />}
    </span>
  )
})
