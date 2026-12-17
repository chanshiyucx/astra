/** A sentence as the lesson has it now. */
export type PlainSentence = { id: number; text: string }

/** A sentence as it was when something about it was stored. */
export type SentenceRecord = { sentence: number; text: string }

export function recordKey(record: SentenceRecord): string {
  return `${record.sentence}\n${record.text}`
}

/** Maps each stored record to the sentence it belongs to now, by id and then by text. */
export function placeRecords<T extends SentenceRecord>(
  records: T[],
  sentences: PlainSentence[],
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
  if (moved.length === 0) return placed
  const byText = new Map<string, number[]>()
  for (const item of sentences) {
    let ids = byText.get(item.text)
    if (!ids) {
      ids = []
      byText.set(item.text, ids)
    }
    ids.push(item.id)
  }
  for (const record of moved) {
    const ids = byText.get(record.text)
    if (!ids) continue
    const match = ids.find((id) => !placed.has(id))
    if (match !== undefined) placed.set(match, record)
  }
  return placed
}
