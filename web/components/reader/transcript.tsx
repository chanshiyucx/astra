'use client'

import { Fragment, memo, useMemo, type MouseEvent } from 'react'
import type { Lesson, Sentence } from '@/lib/content'
import { cn } from '@/lib/utils/style'

type Props = {
  lesson: Lesson
  currentSentence: number
  /** Index into the current sentence's words. */
  currentWord: number
  onWordClick: (ms: number) => void
}

export const Transcript = memo(function Transcript({
  lesson,
  currentSentence,
  currentWord,
  onWordClick,
}: Props) {
  const sentences = useMemo(
    () => new Map(lesson.sentences.map((s) => [s.id, s])),
    [lesson],
  )

  // One handler for every word instead of one closure per word.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const word =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>('[data-start]')
        : null
    if (word) {
      onWordClick(Number(word.dataset.start))
    }
  }

  return (
    <div
      lang="en"
      onClick={onClick}
      className="prose max-w-none prose-rosepine prose-p:leading-[1.85]"
    >
      {lesson.paragraphs.map((p) =>
        p.marker ? (
          // Stage directions such as "[start of story]" read as a divider.
          <p
            key={p.id}
            className="flex items-center gap-3.5 text-[13px] text-subtle italic before:h-px before:flex-1 before:bg-highlight-med after:h-px after:flex-1 after:bg-highlight-med"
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
                />
              </Fragment>
            ))}
          </p>
        ),
      )}
    </div>
  )
})

/** Only the sentence whose `currentWord` changed re-renders. */
const SentenceText = memo(function SentenceText({
  sentence,
  currentWord,
}: {
  sentence: Sentence
  currentWord: number
}) {
  const { text, words } = sentence
  const parts: React.ReactNode[] = []
  let cursor = 0
  words.forEach((w, i) => {
    if (w.charStart > cursor) {
      parts.push(text.slice(cursor, w.charStart))
    }
    const label = text.slice(w.charStart, w.charEnd)
    if (w.start == null) {
      parts.push(label)
    } else {
      const current = i === currentWord
      parts.push(
        <span
          key={i}
          data-start={w.start}
          data-current={current || undefined}
          className={cn(
            'cursor-pointer rounded-[4px] transition-colors duration-100',
            // A tint and an underline in the accent; the text keeps its color so it stays readable.
            current
              ? '-mx-[3px] bg-accent/15 px-[3px] py-px shadow-[inset_0_-2px_0_var(--color-accent)]'
              : 'hover:text-accent',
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
      className={cn(
        '-mx-1 rounded-[5px] box-decoration-clone px-1 py-[3px] transition-colors',
        currentWord >= 0 && 'bg-overlay',
      )}
    >
      {parts}
    </span>
  )
})
