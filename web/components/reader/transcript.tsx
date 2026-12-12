'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import {
  Fragment,
  memo,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import type { Lesson, Sentence } from '@/lib/content'
import { loopMarks, type LoopState } from '@/lib/playback'
import { cn } from '@/lib/utils/style'

type Props = {
  lesson: Lesson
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
        className="prose max-w-none prose-rosepine prose-p:leading-[1.85]"
      >
        {lesson.paragraphs.map((p) =>
          p.marker ? (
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

export function SelectionActions({
  menu,
  allFavorited,
  onLoop,
  onFavorite,
}: {
  menu: SelectionMenu
  allFavorited: boolean
  onLoop: () => void
  onFavorite: (() => void) | null
}) {
  return (
    <div
      lang="zh-CN"
      // Keep selection alive while clicking a menu button.
      onPointerDown={(e) => e.preventDefault()}
      style={{ left: menu.x, top: menu.y }}
      className="absolute z-10 flex h-8 -translate-x-1/2 items-center divide-x divide-surface/30 overflow-hidden rounded-full bg-accent text-xs font-medium whitespace-nowrap text-surface shadow-card dark:divide-base/30 dark:text-base"
    >
      <SelectionButton onClick={onLoop}>
        <RepeatRegular size={14} aria-hidden />
        循环播放
      </SelectionButton>
      {onFavorite && (
        <SelectionButton onClick={onFavorite}>
          {allFavorited ? (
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
    </div>
  )
}

function SelectionButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={() => {
        onClick()
        document.getSelection()?.removeAllRanges()
      }}
      className="flex h-full items-center gap-1.5 px-3 transition-colors hover:bg-surface/15 dark:hover:bg-base/15"
    >
      {children}
    </button>
  )
}

export type SelectionMenu = {
  ids: number[]
  first: number
  last: number
  x: number
  y: number
}

export function useSentenceSelection(boxRef: RefObject<HTMLDivElement | null>) {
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
      const pad = Math.min(56, b.width / 2)
      setMenu({
        ids,
        first: ids[0],
        last: ids[ids.length - 1],
        x: Math.min(Math.max(end.right - b.left, pad), b.width - pad),
        y: end.bottom - b.top + 8,
      })
    }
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

// React Compiler does not memoize per list item; keep memo so only the active sentence re-renders.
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
            'cursor-pointer rounded-sm transition-colors duration-100',
            current
              ? '-mx-0.75 bg-accent/30 px-0.75 py-px shadow-[inset_0_-2px_0_var(--color-accent)]'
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
        '-mx-1 rounded-[5px] box-decoration-clone px-1 py-0.75 transition-[background-color,opacity] duration-200',
        currentWord >= 0 && 'bg-overlay',
        dimmed && 'opacity-40',
        // Background-image highlighter layers cleanly over bg-overlay.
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
