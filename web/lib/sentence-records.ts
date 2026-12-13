export type SentenceRecord = { sentence: number; text: string }

export function recordKey(record: SentenceRecord): string {
  return `${record.sentence}\n${record.text}`
}

/** Maps each stored record to the sentence it belongs to now, by id and then by text. */
export function placeRecords<T extends SentenceRecord>(
  records: T[],
  sentences: { id: number; text: string }[],
): Map<number, T> {
  const byId = new Map(sentences.map((s) => [s.id, s.text]))
  const placed = new Map<number, T>()
  const moved: T[] = []
  for (const record of records) {
    if (byId.get(record.sentence) === record.text) {
      placed.set(record.sentence, record)
    } else {
      moved.push(record)
    }
  }
  for (const record of moved) {
    const match = sentences.find(
      (item) => item.text === record.text && !placed.has(item.id),
    )
    if (match) placed.set(match.id, record)
  }
  return placed
}
