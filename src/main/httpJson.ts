import { net } from 'electron'

/**
 * 고정된 공개 주소에서 작은 JSON 하나를 읽는다. 쿠키·자격증명을 보내지 않고,
 * 리다이렉트·시간 초과·크기 초과는 모두 실패로 본다.
 */
export async function fetchSmallJson(
  url: string,
  limits: { timeoutMs: number; maxBytes: number }
): Promise<unknown> {
  const response = await net.fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(limits.timeoutMs)
  })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)

  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength
    if (total > limits.maxBytes) throw new Error('HTTP response exceeds the size limit')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}
