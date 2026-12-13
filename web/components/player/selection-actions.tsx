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
        'selection-menu absolute z-20 flex h-9 -translate-x-1/2 items-center divide-x divide-surface/30 overflow-hidden rounded-full bg-accent text-xs font-medium whitespace-nowrap text-surface shadow-card md:h-8 dark:divide-base/30 dark:text-base',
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
        .filter((el) => hasSelectedText(range, el))
        .map((el) => Number(el.dataset.sentence))
      if (ids.length === 0) {
        setMenu(null)
        return
      }
      const rects = range.getClientRects()
      const start = rects[0] ?? range.getBoundingClientRect()
      const end = rects[rects.length - 1] ?? start
      const b = box.getBoundingClientRect()
      // Flip above the selection when the menu would fall below the reader.
      const view = box.closest('[data-scroll-root]')?.getBoundingClientRect()
      const room = 48
      const above =
        end.bottom + room > (view?.bottom ?? window.innerHeight) &&
        start.top - room > (view?.top ?? 0)
      setMenu({
        ids,
        first: ids[0],
        last: ids[ids.length - 1],
        x: end.right - b.left,
        y: above ? start.top - b.top - 8 : end.bottom - b.top + 8,
        boxWidth: b.width,
        above,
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
    const box = boxRef.current
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('[data-sentence]')) {
        return
      }
      event.preventDefault()

      // Chrome on macOS selects the word as part of the default menu action.
      // Restore that selection only when there isn't already a selected range.
      const sel = document.getSelection()
      const word = target.closest('[data-start]')
      if (sel?.isCollapsed && word) {
        const range = document.createRange()
        range.selectNodeContents(word)
        sel.removeAllRanges()
        sel.addRange(range)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const currentBox = boxRef.current
      const sel = document.getSelection()
      if (
        currentBox &&
        sel &&
        !sel.isCollapsed &&
        sel.rangeCount > 0 &&
        currentBox.contains(sel.getRangeAt(0).commonAncestorContainer)
      ) {
        event.preventDefault()
        sel.removeAllRanges()
        setMenu(null)
      }
    }
    box?.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('selectionchange', onChange)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      box?.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('selectionchange', onChange)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [boxRef])

  return menu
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
