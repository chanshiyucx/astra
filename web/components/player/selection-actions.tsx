'use client'

import { StarFilled } from '@mingcute/react/core-filled/star'
import { RepeatRegular } from '@mingcute/react/core-regular/repeat'
import { StarRegular } from '@mingcute/react/core-regular/star'
import { useEffect, useState, type ReactNode, type RefObject } from 'react'

export type SelectionMenu = {
  ids: number[]
  first: number
  last: number
  x: number
  y: number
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
      // Preserve the text selection.
      onPointerDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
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
    box?.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('selectionchange', onChange)
    return () => {
      window.clearTimeout(timer)
      box?.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('selectionchange', onChange)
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
