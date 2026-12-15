import type { Route } from 'next'

const LESSONS_PREFIX = '/lessons/'

export const FAVORITES_PATH = '/favorites'
export const STATS_PATH = '/stats'

export function lessonPath(id: string): Route {
  return `${LESSONS_PREFIX}${encodeURIComponent(id)}` as Route
}

export function isLessonPath(pathname: string): boolean {
  return pathname.startsWith(LESSONS_PREFIX)
}

export function parseLessonPath(pathname: string): string | null {
  if (!pathname.startsWith(LESSONS_PREFIX)) return null
  const segment = pathname.slice(LESSONS_PREFIX.length)
  if (!segment || segment.includes('/')) return null
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
