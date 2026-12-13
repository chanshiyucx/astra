'use client'

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { listen, scrollBehavior } from '@/lib/dom'

// A chosen month starts this far in, showing the end of the one before.
const MONTH_INSET = 24
export const dayCell = (scroller: HTMLElement, i: number) =>
  scroller.querySelector<HTMLElement>(`[data-day="${i}"]`)

function scrollToDay(scroller: HTMLElement, i: number, monthStart: boolean) {
  const cell = dayCell(scroller, i)
  if (!cell) return
  const inset = monthStart ? MONTH_INSET : scroller.clientWidth / 2
  scroller.scrollTo({
    left: Math.max(0, cell.offsetLeft - inset),
    behavior: scrollBehavior(),
  })
}

export function useHeatmapScroll({
  initial,
  month,
  firstInMonth,
  pinned,
  onScroll,
}: {
  initial: number
  month: number | null
  firstInMonth: number
  pinned: number | null
  onScroll: () => void
}) {
  const selected = pinned ?? firstInMonth
  const [edges, setEdges] = useState({ left: false, right: false, away: false })
  const scroller = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const clearHover = useEffectEvent(onScroll)
  const prevMonth = useRef(month)
  const centerDay = useEffectEvent((el: HTMLDivElement) => {
    const cell = dayCell(el, selected)
    if (cell) {
      el.scrollLeft =
        cell.offsetLeft -
        (month !== null && pinned === null ? MONTH_INSET : el.clientWidth / 2)
    }
  })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const home = dayCell(el, initial)
    const update = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollWidth - el.scrollLeft - el.clientWidth > 1
      const x = (home?.offsetLeft ?? 0) - el.scrollLeft
      const away = x < 0 || x + 12 > el.clientWidth
      setEdges((prev) =>
        prev.left === left && prev.right === right && prev.away === away
          ? prev
          : { left, right, away },
      )
    }
    const observer = new ResizeObserver(() => {
      if (scroller.current !== el) return
      centerDay(el)
      update()
    })
    const ac = new AbortController()
    observer.observe(el)
    listen(
      el,
      {
        scroll: () => {
          clearHover()
          update()
        },
      },
      ac.signal,
      { passive: true },
    )
    return () => {
      ac.abort()
      observer.disconnect()
    }
  }, [initial])
  useEffect(() => {
    if (prevMonth.current === month) return
    prevMonth.current = month
    if (scroller.current) {
      scrollToDay(scroller.current, firstInMonth, month !== null)
    }
    if (month !== null) {
      card.current?.scrollIntoView({
        block: 'nearest',
        behavior: scrollBehavior(),
      })
    }
  }, [month, firstInMonth])
  const scrollHome = () => {
    if (scroller.current) scrollToDay(scroller.current, initial, false)
  }
  return { card, scroller, edges, scrollHome }
}
