'use client'

import { AIFilled } from '@mingcute/react/core-filled/ai'
import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { cn } from '@/lib/cn'

export type SelectionMenu = {
  ids: number[]
  first: number
  last: number
  x: number
  y: number
  boxWidth: number
  above: boolean
}

export function SelectionActions({
  menu,
  allFavorited,
  onLoop,
  onFavorite,
  onExplain = null,
}: {
  menu: SelectionMenu
  allFavorited: boolean
  onLoop: () => void
  onFavorite: (() => void) | null
  /** Offered for a single sentence only. */
  onExplain?: (() => void) | null
}) {
  const pillRef = useRef<HTMLDivElement>(null)
  const hasFavorite = Boolean(onFavorite)
  const hasExplain = Boolean(onExplain)

  // Clamp by the pill's rendered width, before paint, so it stays inside the text column.
  useLayoutEffect(() => {
    const el = pillRef.current
    if (!el) return
    const pad = Math.min(el.offsetWidth / 2, menu.boxWidth / 2)
    const clamped = Math.min(Math.max(menu.x, pad), menu.boxWidth - pad)
    el.style.left = `${clamped}px`
  }, [menu.x, menu.boxWidth, allFavorited, hasFavorite, hasExplain])

  return (
    <div
      ref={pillRef}
      // Preserve the text selection.
      onPointerDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: menu.x, top: menu.y }}
      className={cn(
        'selection-menu absolute z-20 flex h-9 -translate-x-1/2 items-center divide-x divide-surface/30 overflow-hidden rounded-full bg-accent text-xs font-medium whitespace-nowrap text-surface shadow-card select-none md:h-8 dark:divide-base/30 dark:text-base',
        menu.above && '-translate-y-full',
      )}
    >
      <SelectionButton onClick={onLoop}>
        <RepeatRegular size={14} aria-hidden />
        Loop
      </SelectionButton>
      {onFavorite && (
        <SelectionButton onClick={onFavorite}>
          {allFavorited ? (
            <>
              <StarFilled size={14} aria-hidden />
              Unfavorite
            </>
          ) : (
            <>
              <StarRegular size={14} aria-hidden />
              Favorite
            </>
          )}
        </SelectionButton>
      )}
      {onExplain && (
        <SelectionButton onClick={onExplain}>
          <AIFilled size={14} aria-hidden />
          Explain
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
      className="flex h-full items-center gap-1.5 px-3 transition-colors hover:bg-surface/15 active:bg-surface/25 dark:hover:bg-base/15 dark:active:bg-base/25"
    >
      {children}
    </button>
  )
}

export function useSentenceSelection(boxRef: RefObject<HTMLDivElement | null>) {
  const [menu, setMenu] = useState<SelectionMenu | null>(null)

  useEffect(() => {
    let timer = 0
    let dragging = false
    const box = boxRef.current
    if (!box) return
    // Listen on the scroll container too so drags starting in the margins work.
    const scope = box.closest<HTMLElement>('[data-scroll-root]') ?? box
    const update = () => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setMenu(null)
        return
      }
      let range = sel.getRangeAt(0)
      if (!scope.contains(range.commonAncestorContainer)) {
        setMenu(null)
        return
      }
      const elements = [
        ...box.querySelectorAll<HTMLElement>('[data-sentence]'),
      ].filter((el) => hasSelectedText(range, el))
      if (elements.length === 0) {
        setMenu(null)
        return
      }
      // Snap partial selections to the complete sentence(s) the menu acts on.
      const snapped = sentenceRange(elements[0], elements[elements.length - 1])
      if (
        range.compareBoundaryPoints(Range.START_TO_START, snapped) !== 0 ||
        range.compareBoundaryPoints(Range.END_TO_END, snapped) !== 0
      ) {
        sel.removeAllRanges()
        sel.addRange(snapped)
        range = snapped
      }
      const ids = elements.map((el) => Number(el.dataset.sentence))
      const rects = range.getClientRects()
      const start = rects[0] ?? range.getBoundingClientRect()
      const end = rects[rects.length - 1] ?? start
      const b = box.getBoundingClientRect()
      const view = scope.getBoundingClientRect()
      const gap = 8
      const room = 36 + 16 // Tallest menu plus the scroll fade.
      const below = end.bottom + gap
      const above =
        below > view.bottom - room && start.top - gap >= view.top + room
      // A long selection can fill the reader, leaving neither side free.
      const y = above ? start.top - gap : Math.min(below, view.bottom - room)
      const next: SelectionMenu = {
        ids,
        first: ids[0],
        last: ids[ids.length - 1],
        x: end.right - b.left,
        y: y - b.top,
        boxWidth: b.width,
        above,
      }
      setMenu((prev) => (sameMenu(prev, next) ? prev : next))
    }
    const onChange = () => {
      window.clearTimeout(timer)
      if (document.getSelection()?.isCollapsed) {
        setMenu(null)
      } else if (!dragging) {
        timer = window.setTimeout(update, 200)
      }
    }
    // Wait until a mouse drag ends so snapping never fights the cursor.
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      if (
        event.target instanceof Element &&
        event.target.closest('a, button, .selection-menu')
      ) {
        return
      }
      dragging = true
      window.clearTimeout(timer)
    }
    const onPointerEnd = () => {
      if (!dragging) return
      dragging = false
      update()
    }
    const onContextMenu = (event: MouseEvent) => {
      const sentence =
        event.target instanceof Element
          ? event.target.closest('[data-sentence]')
          : null
      if (!sentence) {
        return
      }
      event.preventDefault()

      // Keep an existing multi-sentence selection that includes this sentence;
      // otherwise select the whole sentence, since every menu action is per-sentence.
      const sel = document.getSelection()
      if (!sel) {
        return
      }
      const existing =
        !sel.isCollapsed && sel.rangeCount > 0 ? sel.getRangeAt(0) : null
      if (
        existing &&
        scope.contains(existing.commonAncestorContainer) &&
        !sentence.contains(existing.commonAncestorContainer) &&
        hasSelectedText(existing, sentence)
      ) {
        return
      }
      const range = sentenceRange(sentence, sentence)
      sel.removeAllRanges()
      sel.addRange(range)
      window.clearTimeout(timer)
      update()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const sel = document.getSelection()
      if (
        sel &&
        !sel.isCollapsed &&
        sel.rangeCount > 0 &&
        scope.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        event.preventDefault()
        sel.removeAllRanges()
        setMenu(null)
      }
    }
    scope.addEventListener('pointerdown', onPointerDown)
    box.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    document.addEventListener('selectionchange', onChange)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      scope.removeEventListener('pointerdown', onPointerDown)
      box.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      document.removeEventListener('selectionchange', onChange)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [boxRef])

  return menu
}

/** Range covering the selectable text from `firstEl` through `lastEl` (excluding aria-hidden flags). */
function sentenceRange(firstEl: Element, lastEl: Element): Range {
  const range = document.createRange()
  const start = edgeTexts(firstEl)
  const end = firstEl === lastEl ? start : edgeTexts(lastEl)
  if (start && end) {
    range.setStart(start.first, 0)
    range.setEnd(end.last, end.last.data.length)
  } else {
    range.setStart(firstEl, 0)
    range.setEnd(lastEl, lastEl.childNodes.length)
  }
  return range
}

function edgeTexts(root: Element): { first: Text; last: Text } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let first: Text | null = null
  let last: Text | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (
      !node.nodeValue ||
      node.parentElement?.closest('[aria-hidden="true"]')
    ) {
      continue
    }
    first ??= node as Text
    last = node as Text
  }
  return first && last ? { first, last } : null
}

function sameMenu(a: SelectionMenu | null, b: SelectionMenu): boolean {
  return (
    a !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.boxWidth === b.boxWidth &&
    a.above === b.above &&
    a.ids.length === b.ids.length &&
    a.ids.every((id, i) => id === b.ids[i])
  )
}

function hasSelectedText(range: Range, el: Element): boolean {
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
