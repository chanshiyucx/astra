/** A favorited or explained sentence, marked beside the reader's scrollbar. */
export type SentenceMark = {
  id: number
  start: number
  text: string
  explained: boolean
}

/** Marks drawn as one: at the first mark's place, with the explain icon if any is explained. */
export type MarkGroup = {
  marks: SentenceMark[]
  /** Distance from the top, 0–1 of the track. */
  at: number
  explained: boolean
}

/**
 * Groups marks that would sit closer than `minGap` pixels on a track `height`
 * pixels tall. Each group starts at its first mark, so groups never overlap.
 * Without a measured height every mark stands alone.
 */
export function groupMarks(
  marks: SentenceMark[],
  duration: number,
  height: number | null,
  minGap: number,
): MarkGroup[] {
  if (duration <= 0) return []
  const sorted = [...marks].sort((a, b) => a.start - b.start || a.id - b.id)
  const groups: MarkGroup[] = []
  for (const mark of sorted) {
    const at = Math.min(Math.max(mark.start / duration, 0), 1)
    const last = groups.at(-1)
    if (
      last &&
      height !== null &&
      height > 0 &&
      (at - last.at) * height < minGap
    ) {
      last.marks.push(mark)
      last.explained ||= mark.explained
    } else {
      groups.push({ marks: [mark], at, explained: mark.explained })
    }
  }
  return groups
}

/** Where a click on the group goes: the mark after the current sentence, else the first. */
export function nextInGroup(
  group: MarkGroup,
  currentSentence: number,
): SentenceMark {
  const i = group.marks.findIndex((m) => m.id === currentSentence)
  return group.marks[(i + 1) % group.marks.length]
}
