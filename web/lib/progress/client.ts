import { callApi } from '@/lib/api-client'
import { progressDataSchema, type ProgressData } from '@/lib/progress/model'

const API = '/api/progress'

export async function fetchProgress(
  signal?: AbortSignal,
): Promise<ProgressData> {
  return progressDataSchema.parse(await callApi(API, { signal }))
}

// keepalive lets the upload finish while the page closes.
export async function uploadProgress(
  data: ProgressData,
  keepalive = false,
): Promise<ProgressData> {
  const body = await callApi(API, {
    method: 'POST',
    body: JSON.stringify(data),
    keepalive,
  })
  return progressDataSchema.parse(body)
}
