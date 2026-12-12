'use client'

import { memo, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { ReaderSentence } from '@/lib/schema'

function Flag({ label, pending }: { label: 'A' | 'B'; pending?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block rounded-sm px-1 align-[0.15em] font-mono text-[10px] leading-4 font-bold not-italic select-none',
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
  flagA,
  flagB,
}: {
  sentence: ReaderSentence
  mark?: number
  currentWord: number
  dimmed?: boolean
  favorite: boolean
  flagA: 'set' | 'pending' | null
  flagB: boolean
}) {
  const { text, words } = sentence
  const parts: ReactNode[] = []
  let cursor = 0
  words.forEach((w, i) => {
    if (w.charStart > cursor) {
      parts.push(text.slice(cursor, w.charStart))
    }
    const label = text.slice(w.charStart, w.charEnd)
    if (w.start === null) {
      parts.push(label)
    } else {
      const current = i === currentWord
      parts.push(
        <span
          key={w.charStart}
          data-start={w.start}
          data-current={current || undefined}
          className={cn(
            'cursor-pointer rounded-[3px] transition-[background-color,box-shadow,color] duration-100',
            current
              ? 'bg-accent/20 shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-accent)_20%,transparent),inset_0_-2px_var(--color-accent)] duration-75'
              : 'hover:bg-accent/12 hover:shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-accent)_12%,transparent)]',
          )}
        >
          {label}
        </span>,
      )
    }
    cursor = w.charEnd
  })
  if (cursor < text.length) {
    parts.push(text.slice(cursor))
  }

  return (
    <span
      data-sentence={
        sentence.start === null ? undefined : (mark ?? sentence.id)
      }
      className={cn(
        '-mx-1 rounded-[5px] box-decoration-clone px-1 py-0.75 transition-[background-color,opacity] duration-200',
        currentWord >= 0 && 'bg-accent/7 dark:bg-accent/10',
        dimmed && 'opacity-40',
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
