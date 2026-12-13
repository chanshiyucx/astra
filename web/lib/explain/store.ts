import 'server-only'
import {
  explanationsFileSchema,
  NO_EXPLANATIONS,
  type ExplanationsFile,
} from '@/lib/explain/model'
import type { UserFile } from '@/lib/user-data'

/** Use a lesson slug from the catalog, never raw input. */
export function explanationsFile(lesson: string): UserFile<ExplanationsFile> {
  return {
    key: `user/explanations/${lesson}.json`,
    parse: (json) => explanationsFileSchema.parse(json),
    empty: NO_EXPLANATIONS,
  }
}
