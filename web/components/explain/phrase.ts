import { surfaceRanges, type ExplanationEntry } from '@/lib/explain/model'

/** The iris underlay on an explained phrase, in the panel and in the reader. */
export const PHRASE_UNDERLAY =
  'bg-linear-to-b from-transparent from-58% to-iris/28 to-58% box-decoration-clone'

/**
 * The same underlay inside a favorited sentence: opaque and as tall as the gold
 * favorite band, so the band turns iris under a phrase instead of mixing.
 */
export const PHRASE_UNDERLAY_ON_FAVORITE =
  'bg-linear-to-b from-transparent from-55% to-[color-mix(in_oklab,var(--color-iris)_28%,var(--color-surface))] to-55% box-decoration-clone'

const cache = new WeakMap<ExplanationEntry, [number, number][]>()

/**
 * Where an explanation's phrases sit in its sentence. Cached per stored entry,
 * so a memoized sentence keeps the same array between renders.
 */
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
