import { applicationDefault } from 'firebase-admin/app'

// A profile search is always owner-triggered and is capped again by the API
// route (five terms, 25 results each). A larger per-query page gives broad,
// evidence-first discovery more room without silently starting a crawl.
const maximumPreviewResults = 25

export type GoogleAgentSearchReadiness = {
  status: 'NOT_CONFIGURED' | 'READY_FOR_PREVIEW'
  mode: 'CURATED_WEBSITE_SEARCH'
  projectConfigured: boolean
  searchAppConfigured: boolean
  serviceCredentialConfigured: boolean
  message: string
}

export type GoogleAgentSearchPreview = {
  query: string
  results: Array<{ id: string; title: string; url: string; snippet: string | null }>
}

export class GoogleAgentSearchConfigurationError extends Error {}
export class GoogleAgentSearchProviderError extends Error {}

function configured(value: string | undefined) {
  return Boolean(value?.trim())
}

function getConfiguration(environment = process.env) {
  return {
    projectId: environment.GOOGLE_AGENT_SEARCH_PROJECT_ID?.trim() ?? '',
    location: environment.GOOGLE_AGENT_SEARCH_LOCATION?.trim() || 'global',
    searchAppId: environment.GOOGLE_AGENT_SEARCH_APP_ID?.trim() ?? '',
    credentialsPath: environment.GOOGLE_APPLICATION_CREDENTIALS?.trim() ?? '',
    useApplicationDefaultCredentials: environment.GOOGLE_AGENT_SEARCH_USE_APPLICATION_DEFAULT_CREDENTIALS === 'true',
  }
}

export function getGoogleAgentSearchReadiness(environment = process.env): GoogleAgentSearchReadiness {
  const configuration = getConfiguration(environment)
  const serviceCredentialConfigured = configured(configuration.credentialsPath) || configuration.useApplicationDefaultCredentials
  const ready = configured(configuration.projectId) && configured(configuration.searchAppId) && serviceCredentialConfigured
  return {
    status: ready ? 'READY_FOR_PREVIEW' : 'NOT_CONFIGURED',
    mode: 'CURATED_WEBSITE_SEARCH',
    projectConfigured: configured(configuration.projectId),
    searchAppConfigured: configured(configuration.searchAppId),
    serviceCredentialConfigured,
    message: ready
      ? 'Server-side preview is ready. An owner may explicitly save an allowlisted result as an editable researching record; active pursuit still requires separate human approval.'
      : 'Create a curated Google Agent Search app, grant its service credential access, and configure the server environment. No external search is running.',
  }
}

function requiredConfiguration() {
  const configuration = getConfiguration()
  if (!configuration.projectId || !configuration.searchAppId || (!configuration.credentialsPath && !configuration.useApplicationDefaultCredentials)) {
    throw new GoogleAgentSearchConfigurationError('Google Agent Search is not configured. Add the project ID, search app ID, and a server credential source before requesting a preview.')
  }
  return configuration
}

function searchUrl(configuration: ReturnType<typeof getConfiguration>) {
  const projectId = encodeURIComponent(configuration.projectId)
  const location = encodeURIComponent(configuration.location)
  const appId = encodeURIComponent(configuration.searchAppId)
  return `https://discoveryengine.googleapis.com/v1/projects/${projectId}/locations/${location}/collections/default_collection/engines/${appId}/servingConfigs/default_search:search`
}

function textAt(value: unknown, maximumLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maximumLength) || null : null
}

function safeHttpsUrl(value: unknown) {
  const text = textAt(value, 2_048)
  if (!text) return null
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

/**
 * Preview results have not been fully qualified yet, so unknown commercial
 * facts remain visible for review. Clear staffing and government listings are
 * different: both are out of scope for this product and must not leak into a
 * candidate queue merely because an approved source indexed them.
 */
function isExcludedCandidate(title: string, snippet: string | null) {
  const text = `${title} ${snippet ?? ''}`.toLocaleLowerCase()
  return [
    'staff augmentation', 'staffing', 'contract-to-hire', 'contract to hire',
    'recruitment', 'recruiter', 'placement', 'named resource',
    'government contract', 'government procurement', 'federal contract', 'public sector tender',
  ].some((phrase) => text.includes(phrase))
}

function previewResults(payload: unknown): GoogleAgentSearchPreview['results'] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { results?: unknown }).results)) return []
  return (payload as { results: unknown[] }).results.slice(0, maximumPreviewResults).flatMap((result, index) => {
    if (!result || typeof result !== 'object') return []
    const document = (result as { document?: unknown }).document
    if (!document || typeof document !== 'object') return []
    const derived = (document as { derivedStructData?: unknown }).derivedStructData
    const struct = document as { id?: unknown; structData?: unknown }
    const data = derived && typeof derived === 'object' ? derived as Record<string, unknown> : {}
    const source = struct.structData && typeof struct.structData === 'object' ? struct.structData as Record<string, unknown> : {}
    const url = safeHttpsUrl(data.link ?? source.link ?? source.url)
    if (!url) return []
    const snippets = Array.isArray(data.snippets) ? data.snippets : []
    const firstSnippet = snippets.find((snippet) => snippet && typeof snippet === 'object' && typeof (snippet as { snippet?: unknown }).snippet === 'string') as { snippet?: unknown } | undefined
    const title = textAt(data.title ?? source.title, 500) ?? new URL(url).hostname
    const snippet = textAt(firstSnippet?.snippet ?? data.snippet ?? source.snippet, 2_000)
    if (isExcludedCandidate(title, snippet)) return []
    return [{
      id: textAt(struct.id, 500) ?? `result-${index + 1}`,
      title,
      url,
      snippet,
    }]
  })
}

/**
 * Defense in depth for curated website search. The Agent Search application
 * must also be configured with the same sites, but the API never returns a
 * result outside the owner-approved source plan.
 */
export function limitGoogleAgentSearchPreview(preview: GoogleAgentSearchPreview, approvedPatterns: string[]): GoogleAgentSearchPreview {
  const patterns = approvedPatterns.flatMap((pattern) => {
    try { return [new URL(pattern)] } catch { return [] }
  })
  const allowed = (resultUrl: string) => {
    try {
      const candidate = new URL(resultUrl)
      return patterns.some((pattern) => {
        if (candidate.origin !== pattern.origin) return false
        const pathPrefix = pattern.pathname.endsWith('/') ? pattern.pathname : `${pattern.pathname}/`
        return candidate.pathname === pattern.pathname || candidate.pathname.startsWith(pathPrefix)
      })
    } catch { return false }
  }
  return { ...preview, results: preview.results.filter((result) => allowed(result.url) && !isExcludedCandidate(result.title, result.snippet)) }
}

export async function previewGoogleAgentSearch(input: { query: string; pageSize?: number }): Promise<GoogleAgentSearchPreview> {
  const configuration = requiredConfiguration()
  const accessToken = await applicationDefault().getAccessToken()
  if (!accessToken.access_token) throw new GoogleAgentSearchConfigurationError('The configured Google service credential could not obtain an access token.')

  const response = await fetch(searchUrl(configuration), {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: input.query, pageSize: Math.min(Math.max(input.pageSize ?? 10, 1), maximumPreviewResults) }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new GoogleAgentSearchProviderError('Google Agent Search rejected the server credential. Verify the API is enabled and the service account has access to the search app.')
    throw new GoogleAgentSearchProviderError(`Google Agent Search preview failed with status ${response.status}.`)
  }
  return { query: input.query, results: previewResults(await response.json()) }
}
