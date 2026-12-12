import 'server-only'
import { NO_STATS, statsSchema } from '@/lib/stats/model'
import { openUserFile } from '@/lib/user-data'

export function openStats(request: Request) {
  return openUserFile(request, {
    key: 'user/stats.json',
    parse: (json) => statsSchema.parse(json),
    empty: NO_STATS,
  })
}
