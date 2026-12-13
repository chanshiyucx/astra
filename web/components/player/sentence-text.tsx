'use client'

import { Fragment, memo, type ReactNode } from 'react'
import {
  PHRASE_UNDERLAY,
  PHRASE_UNDERLAY_ON_FAVORITE,
} from '@/components/explain/phrase'
import { cn } from '@/lib/cn'
import { splitRanges } from '@/lib/explain/model'
import type { ReaderSentence } from '@/lib/schema'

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
  currentWord,
  dimmed = false,
  favorite,
  focused = false,
  phrases,
  flagA,
  flagB,
}: {
  sentence: ReaderSentence
  mark?: number
  currentWord: number
  dimmed?: boolean
  favorite: boolean
  /** The sentence the explanation panel shows. */
  focused?: boolean
  /** Explained phrases as [start, end) offsets in the text, underlaid in iris. */
  phrases?: readonly (readonly [number, number])[]
  flagA: 'set' | 'pending' | null
  flagB: boolean
}) {
  const { text, words } = sentence
  // Text between `from` and `to`, with explained phrases underlaid.
  const slice = (from: number, to: number): ReactNode =>
    phrases?.length
      ? splitRanges(from, to, phrases).map(([a, b, inside]) =>
          inside ? (
            <span
              key={a}
              className={
                favorite ? PHRASE_UNDERLAY_ON_FAVORITE : PHRASE_UNDERLAY
              }
            >
              {text.slice(a, b)}
            </span>
          ) : (
            text.slice(a, b)
          ),
        )
      : text.slice(from, to)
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
              ? 'bg-accent/20 shadow-underline ring-2 ring-accent/20 duration-75'
              : 'hover:bg-accent/12 hover:ring-2 hover:ring-accent/12',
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
      data-sentence={
        sentence.start === null ? undefined : (mark ?? sentence.id)
      }
      className={cn(
        '-mx-1 rounded-md box-decoration-clone px-1 py-0.75 transition-[background-color,opacity] duration-200',
        currentWord >= 0 && 'bg-accent/7 dark:bg-accent/10',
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
