export type Availability = 'ready' | 'missing' | 'retry'
export async function mediaAvailability(src: string | undefined, signal: AbortSignal): Promise<Availability> {
  if (!src) return 'missing'
  try {
    const url = new URL(src, location.origin)
    if (url.origin !== location.origin) return 'retry'
    const result = await fetch(url, { headers: { Range: 'bytes=0-1' }, cache: 'no-store', signal })
    await result.body?.cancel()
    if (result.status === 404 || result.status === 410) return 'missing'
    if (!result.ok || result.headers.get('Content-Type')?.startsWith('text/html')) return 'retry'
    return 'ready'
  } catch {
    return 'retry'
  }
}
