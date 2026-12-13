export type SentenceMark = {
  id: number
  start: number
  text: string
  explained: boolean
}

export type MarkGroup = {
  marks: SentenceMark[]
  /** Normalized 0–1 vertical position on the track. */
  at: number
  explained: boolean
}

/** Merges marks closer than `minGap` px from each group's first mark; ungrouped until `height > 0`. */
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

export function nextInGroup(
  group: MarkGroup,
  currentSentence: number,
): SentenceMark {
  const i = group.marks.findIndex((m) => m.id === currentSentence)
  return group.marks[(i + 1) % group.marks.length]
}
