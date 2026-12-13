'use client'

import { useEffect, useState, type RefObject } from 'react'
import { closestTarget } from '@/lib/dom'

export type SelectionMenu = {
  ids: number[]
  first: number
  last: number
  x: number
  y: number
  boxWidth: number
  above: boolean
}

const MENU_GAP = 8
// The tallest menu plus the scroll fade.
const MENU_ROOM = 36 + 16

/** Snaps a text selection to whole sentences and places the menu that acts on them. */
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
      const selected = selectedRange(sel, scope)
      const elements = selected
        ? [...box.querySelectorAll<HTMLElement>('[data-sentence]')].filter(
            (el) => hasSelectedText(selected, el),
          )
        : []
      if (!sel || !selected || elements.length === 0) {
        setMenu(null)
        return
      }
      // Snap partial selections to the complete sentence(s) the menu acts on.
      const range = sentenceRange(elements[0], elements[elements.length - 1])
      if (
        selected.compareBoundaryPoints(Range.START_TO_START, range) !== 0 ||
        selected.compareBoundaryPoints(Range.END_TO_END, range) !== 0
      ) {
        sel.removeAllRanges()
        sel.addRange(range)
      }
      const ids = elements.map((el) => Number(el.dataset.sentence))
      const rects = range.getClientRects()
      const start = rects[0] ?? range.getBoundingClientRect()
      const end = rects[rects.length - 1] ?? start
      const b = box.getBoundingClientRect()
      const view = scope.getBoundingClientRect()
      const below = end.bottom + MENU_GAP
      const above =
        below > view.bottom - MENU_ROOM &&
        start.top - MENU_GAP >= view.top + MENU_ROOM
      // A long selection can fill the reader, leaving neither side free.
      const y = above
        ? start.top - MENU_GAP
        : Math.min(below, view.bottom - MENU_ROOM)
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
      if (closestTarget(event.target, 'a, button, .selection-menu')) {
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
      const sentence = closestTarget(event.target, '[data-sentence]')
      if (!sentence) {
        return
      }
      event.preventDefault()

      // Keep an existing multi-sentence selection covering this sentence; otherwise select it whole.
      const sel = document.getSelection()
      if (!sel) {
        return
      }
      const existing = selectedRange(sel, scope)
      if (
        existing &&
        !sentence.contains(existing.commonAncestorContainer) &&
        hasSelectedText(existing, sentence)
      ) {
        return
      }
      sel.removeAllRanges()
      sel.addRange(sentenceRange(sentence, sentence))
      window.clearTimeout(timer)
      update()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const sel = document.getSelection()
      if (sel && selectedRange(sel, scope)) {
        event.preventDefault()
        sel.removeAllRanges()
        setMenu(null)
      }
    }

    const ac = new AbortController()
    const { signal } = ac
    scope.addEventListener('pointerdown', onPointerDown, { signal })
    box.addEventListener('contextmenu', onContextMenu, { signal })
    window.addEventListener('pointerup', onPointerEnd, { signal })
    window.addEventListener('pointercancel', onPointerEnd, { signal })
    document.addEventListener('selectionchange', onChange, { signal })
    document.addEventListener('keydown', onKeyDown, { signal })
    return () => {
      ac.abort()
      window.clearTimeout(timer)
      setMenu(null)
    }
  }, [boxRef])

  return menu
}

/** The selection's range while it holds text inside `scope`. */
function selectedRange(sel: Selection | null, scope: Element): Range | null {
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    return null
  }
  const range = sel.getRangeAt(0)
  return scope.contains(range.commonAncestorContainer) ? range : null
}

/** Selectable text range from `firstEl` through `lastEl`, skipping aria-hidden flags. */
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
  const part = sentenceRange(el, el)
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) {
    part.setStart(range.startContainer, range.startOffset)
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) {
    part.setEnd(range.endContainer, range.endOffset)
  }
  return part.toString().trim() !== ''
}
