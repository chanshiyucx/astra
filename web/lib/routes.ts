import type { Route } from 'next'

export const FAVORITES_PATH = '/favorites'
export const STATS_PATH = '/stats'

export function lessonHref(id: string): Route {
  return `/lessons/${encodeURIComponent(id)}` as Route
}
