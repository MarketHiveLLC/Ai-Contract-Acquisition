/**
 * A deliberately narrow verifier for the public WantBuilt request detail
 * markup. The caller must fetch from an approved HTTPS origin without following
 * redirects and must impose a response-size and timeout limit. Do not use
 * search snippets, scripts, or user-submitted text as proof of status.
 */
export type WantBuiltVerification =
  | { verified: true; requester: string }
  | { verified: false; reason: string }

export function verifyWantBuiltRequest(url: string, html: string): WantBuiltVerification {
  let parsed: URL
  try { parsed = new URL(url) } catch { return { verified: false, reason: 'INVALID_URL' } }
  if (parsed.origin !== 'https://wantbuilt.com' || !/^\/en\/requests\/[^/]+\/?$/.test(parsed.pathname) || parsed.search || parsed.hash) {
    return { verified: false, reason: 'UNSUPPORTED_SOURCE_URL' }
  }

  // Ignore Next.js serialized payloads and arbitrary script content. Require
  // the site’s visible detail status and requester card to appear in markup.
  const visible = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  const pills = visible.match(/<div\b[^>]*class="[^"]*\bdetail-pills\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? ''
  if (!/>\s*Open for applications\s*</i.test(pills) || !/>\s*Community post\s*</i.test(pills) || /example|preview/i.test(pills)) {
    return { verified: false, reason: 'NOT_CONFIRMED_OPEN_COMMUNITY_POST' }
  }
  const card = visible.match(/<div\b[^>]*class="[^"]*\brequester-card\b[^"]*"[^>]*>([\s\S]*?)<\/aside>/i)?.[1] ?? ''
  const requester = card.match(/<small\b[^>]*>\s*Posted by\s*<\/small>\s*<strong\b[^>]*>([^<]{2,200})<\/strong>/i)?.[1]?.trim()
  if (!requester || /^(?:anonymous|unknown|none|n\/?a)$/i.test(requester)) return { verified: false, reason: 'REQUESTER_NOT_CONFIRMED' }
  // Refuse markup entities or controls rather than misrepresenting a name.
  if (/[&<>\x00-\x1f]/.test(requester)) return { verified: false, reason: 'REQUESTER_REQUIRES_MANUAL_REVIEW' }
  return { verified: true, requester }
}

export async function fetchAndVerifyWantBuiltRequest(url: string, requestFetch: typeof fetch = fetch): Promise<WantBuiltVerification> {
  // Validate the exact origin/path before performing any network request.
  const validUrl = verifyWantBuiltRequest(url, '')
  if (!validUrl.verified && (validUrl.reason === 'INVALID_URL' || validUrl.reason === 'UNSUPPORTED_SOURCE_URL')) return validUrl
  try {
    const response = await requestFetch(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { accept: 'text/html', 'user-agent': 'AI-Contract-Acquisition-Agent/1.0' },
    })
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html') || !response.body) return { verified: false, reason: 'SOURCE_UNAVAILABLE' }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.length
      if (total > 1_000_000) { await reader.cancel(); return { verified: false, reason: 'SOURCE_RESPONSE_TOO_LARGE' } }
      chunks.push(value)
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    return verifyWantBuiltRequest(url, new TextDecoder().decode(bytes))
  } catch { return { verified: false, reason: 'SOURCE_UNAVAILABLE' } }
}
