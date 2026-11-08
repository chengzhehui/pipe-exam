export async function loadJsonAsset(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  if (!url.endsWith('.gz') || response.headers.get('content-encoding')?.includes('gzip')) return response.json()
  if (!response.body || !('DecompressionStream' in window)) throw new Error('Gzip decoding unavailable')
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
