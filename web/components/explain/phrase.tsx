import type { ReactNode } from 'react'
import {
  splitRanges,
  surfaceRanges,
  type ExplanationEntry,
} from '@/lib/explain/model'

export const PHRASE_UNDERLAY =
  'bg-linear-to-b from-transparent from-58% to-iris/28 to-58% box-decoration-clone'

// Opaque iris band matching the gold favorite band height so colors don't mix.
export const PHRASE_UNDERLAY_ON_FAVORITE =
  'bg-linear-to-b from-transparent from-55% to-[color-mix(in_oklab,var(--color-iris)_28%,var(--color-surface))] to-55% box-decoration-clone'

type Ranges = readonly (readonly [number, number])[]

const cache = new WeakMap<ExplanationEntry, [number, number][]>()

// Cached per entry so memoized SentenceText keeps a stable array reference.
export function phraseRanges(
  entry: ExplanationEntry | undefined,
): [number, number][] | undefined {
  if (!entry) return undefined
  let ranges = cache.get(entry)
  if (!ranges) {
    ranges = surfaceRanges(entry.text, entry.result.chunks)
    cache.set(entry, ranges)
  }
  return ranges
}

/** `text` from `from` to `to`, with the explained phrases in it underlaid. */
export function highlightPhrases(
  text: string,
  ranges: Ranges | undefined,
  { from = 0, to = text.length, underlay = PHRASE_UNDERLAY } = {},
): ReactNode {
  if (!ranges?.length) {
    return text.slice(from, to)
  }
  return splitRanges(from, to, ranges).map(([a, b, inside]) =>
    inside ? (
      <span key={a} className={underlay}>
        {text.slice(a, b)}
      </span>
    ) : (
      text.slice(a, b)
    ),
  )
}
