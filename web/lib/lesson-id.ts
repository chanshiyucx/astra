/** The leading number of a lesson directory name ("0016-Attending an Ex’s Wedding" -> "0016"). */
export function lessonNumber(dir: string): string | null {
  return /^\d+/.exec(dir)?.[0] ?? null;
}
