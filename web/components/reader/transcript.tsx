'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import type { Lesson, Sentence } from '@/lib/content'
import { cn } from '@/lib/utils/style'

/** What the text shows of a loop, by sentence id. */
export type LoopView = {
  /** Sentences being repeated. */
  ids: Set<number>
  /** Where the A and B flags go; null for a single-sentence loop. */
  a: number | null
  b: number | null
  /** A is marked and B is not yet. */
  pending: boolean
}

type Props = {
  lesson: Lesson
  currentSentence: number
  /** Index into the current sentence's words. */
  currentWord: number
  loop: LoopView | null
  /** Ids of the favorite sentences. */
  favorites: Set<number>
  onWordClick: (ms: number) => void
  /** Loop the sentences from `firstId` to `lastId`. */
  onLoopSelection: (firstId: number, lastId: number) => void
  /** Favorite the selected sentences, or unfavorite them if all are; null when favorites are off. */
  onFavoriteSelection: ((ids: number[]) => void) | null
}

export const Transcript = memo(function Transcript({
  lesson,
  currentSentence,
  currentWord,
  loop,
  favorites,
  onWordClick,
  onLoopSelection,
  onFavoriteSelection,
}: Props) {
  const sentences = useMemo(
    () => new Map(lesson.sentences.map((s) => [s.id, s])),
    [lesson],
  )
  const boxRef = useRef<HTMLDivElement>(null)
  const selection = useSentenceSelection(boxRef)

  // One handler for every word instead of one closure per word.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    // The end of a drag that selected text is not a click on a word.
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
                    dimmed={!!loop && !loop.pending && !loop.ids.has(id)}
                    favorite={favorites.has(id)}
                    flagA={
                      loop?.a === id ? (loop.pending ? 'pending' : 'set') : null
                    }
                    flagB={loop?.b === id}
                  />
                </Fragment>
              ))}
            </p>
          ),
        )}
      </div>

      {selection && (
        <SelectionPill menu={selection}>
          <SelectionButton
            onClick={() => onLoopSelection(selection.first, selection.last)}
          >
            <RepeatRegular size={14} aria-hidden />
            循环播放
          </SelectionButton>
          {onFavoriteSelection && (
            <SelectionButton onClick={() => onFavoriteSelection(selection.ids)}>
              {/* The star shows what is so now: filled, already favorites. */}
              {selection.ids.every((id) => favorites.has(id)) ? (
                <>
                  <StarFilled size={14} aria-hidden />
                  取消收藏
                </>
              ) : (
                <>
                  <StarRegular size={14} aria-hidden />
                  收藏
                </>
              )}
            </SelectionButton>
          )}
        </SelectionPill>
      )}
    </div>
  )
})

/** The menu over a selection, placed by useSentenceSelection. */
export function SelectionPill({
  menu,
  children,
}: {
  menu: SelectionMenu
  children: React.ReactNode
}) {
  return (
    <div
      lang="zh-CN"
      // Keep the selection while a button is pressed.
      onPointerDown={(e) => e.preventDefault()}
      style={{ left: menu.x, top: menu.y }}
      className="absolute z-10 flex h-8 -translate-x-1/2 items-center divide-x divide-surface/30 overflow-hidden rounded-full bg-accent text-xs font-medium whitespace-nowrap text-surface shadow-card dark:divide-base/30 dark:text-base"
    >
      {children}
    </div>
  )
}

/** A button in the menu over a selection; clears the selection once used. */
export function SelectionButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={() => {
        onClick()
        document.getSelection()?.removeAllRanges()
      }}
      className="hover:bg-black/10 flex h-full items-center gap-1.5 px-3 transition-colors"
    >
      {children}
    </button>
  )
}

/** The sentences with selected text in them, in order, and where the menu goes. */
export type SelectionMenu = {
  ids: number[]
  first: number
  last: number
  x: number
  y: number
}

/**
 * The sentences a text selection inside `boxRef` covers, and where to put the button
 * that loops them: just below the end of the selection, in the box's coordinates.
 */
export function useSentenceSelection(
  boxRef: React.RefObject<HTMLDivElement | null>,
) {
  const [menu, setMenu] = useState<SelectionMenu | null>(null)

  useEffect(() => {
    let timer = 0
    const update = () => {
      const box = boxRef.current
      const sel = document.getSelection()
      if (!box || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setMenu(null)
        return
      }
      const range = sel.getRangeAt(0)
      if (!box.contains(range.commonAncestorContainer)) {
        setMenu(null)
        return
      }
      // Sentences with selected text in them; one the selection only touches does not count.
      const ids = [...box.querySelectorAll<HTMLElement>('[data-sentence]')]
        .filter((el) => selectedText(range, el))
        .map((el) => Number(el.dataset.sentence))
      if (ids.length === 0) {
        setMenu(null)
        return
      }
      const rects = range.getClientRects()
      const end = rects[rects.length - 1] ?? range.getBoundingClientRect()
      const b = box.getBoundingClientRect()
      setMenu({
        ids,
        first: ids[0],
        last: ids[ids.length - 1],
        x: Math.min(Math.max(end.right - b.left, 56), b.width - 56),
        y: end.bottom - b.top + 8,
      })
    }
    // Wait for the drag (or the handles on a phone) to settle; hide at once when cleared.
    const onChange = () => {
      window.clearTimeout(timer)
      if (document.getSelection()?.isCollapsed) {
        setMenu(null)
      } else {
        timer = window.setTimeout(update, 200)
      }
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [boxRef])

  return menu
}

function selectedText(range: Range, el: Element): boolean {
  if (!range.intersectsNode(el)) {
    return false
  }
  const part = document.createRange()
  part.selectNodeContents(el)
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) {
    part.setStart(range.startContainer, range.startOffset)
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) {
    part.setEnd(range.endContainer, range.endOffset)
  }
  return part.toString().trim() !== ''
}

/** The A / B flag at the edge of an A-B loop; outlined while waiting for B. */
function Flag({ label, pending }: { label: 'A' | 'B'; pending?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block rounded-[4px] px-1 align-[0.15em] font-mono text-[10px] leading-4 font-bold not-italic select-none',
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

/** Only the sentences whose props changed re-render. */
export const SentenceText = memo(function SentenceText({
  sentence,
  mark = sentence.id,
  currentWord,
  dimmed = false,
  favorite,
  flagA,
  flagB,
}: {
  sentence: Sentence
  /** What the selection menu reports for this sentence: its id unless given. */
  mark?: number
  currentWord: number
  /** Outside the loop while one plays: faded, so the looped sentences stand out. */
  dimmed?: boolean
  favorite: boolean
  flagA: 'set' | 'pending' | null
  flagB: boolean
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
              ? '-mx-[3px] bg-accent/30 px-[3px] py-px shadow-[inset_0_-2px_0_var(--color-accent)]'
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
      data-sentence={mark}
      className={cn(
        '-mx-1 rounded-[5px] box-decoration-clone px-1 py-[3px] transition-[background-color,opacity] duration-200',
        // The sentence playing now: the same fill in a loop or not. A loop is shown by fading
        // everything outside it, not by marking the sentences in it.
        currentWord >= 0 && 'bg-overlay',
        dimmed && 'opacity-40',
        // A highlighter stroke along the lower part of each line: an image, so it shows
        // over the color fills above.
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
