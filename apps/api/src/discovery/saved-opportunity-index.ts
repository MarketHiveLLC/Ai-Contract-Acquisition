/**
 * Normalize source URLs only for duplicate detection. It deliberately removes
 * fragments and common analytics parameters, but preserves meaningful query
 * parameters that may identify a marketplace listing.
 */
export function canonicalOpportunitySourceUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    url.protocol = url.protocol.toLocaleLowerCase()
    url.hostname = url.hostname.toLocaleLowerCase()
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      const normalized = key.toLocaleLowerCase()
      if (normalized.startsWith('utm_') || normalized === 'gclid' || normalized === 'fbclid') url.searchParams.delete(key)
    }
    url.searchParams.sort()
    return url.toString()
  } catch {
    return null
  }
}

export function isSavedOpportunitySource(savedSourceUrls: ReadonlySet<string>, candidateUrl: string) {
  const canonical = canonicalOpportunitySourceUrl(candidateUrl)
  return canonical !== null && savedSourceUrls.has(canonical)
}
