import 'server-only'
import {
  NO_PROGRESS,
  progressSchema,
  type StoredProgress,
} from '@/lib/progress/model'
import { openUserFile } from '@/lib/user-data'

export function openProgress(request: Request) {
  return openUserFile<StoredProgress>(request, {
    key: 'user/progress.json',
    parse: (json) => progressSchema.parse(json),
    empty: { schema: 1, ...NO_PROGRESS },
  })
}
