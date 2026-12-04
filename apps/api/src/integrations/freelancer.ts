import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireVerifiedOwner } from '../auth/require-auth.js'

const freelancerApiOrigin = 'https://www.freelancer.com/api/projects/0.1'
const freelancerWebOrigin = 'https://www.freelancer.com'
const maximumPageSize = 50
const maximumListingAgeMs = 30 * 24 * 60 * 60 * 1_000

export type FreelancerIntegrationReadiness = {
  status: 'DISABLED_BY_OWNER' | 'ACTIVATION_REQUIREMENTS_INCOMPLETE'
  mode: 'READ_ONLY_DISCOVERY_PREPARED'
  endpointRegistration: 'COMMENTED_OUT'
  externalCallsEnabled: false
  accessTokenConfigured: boolean
  clientSecretConfigured: boolean
  message: string
}

export type FreelancerListing = {
  id: number
  title: string
  descriptionPreview: string | null
  sourceUrl: string
  status: string | null
  contractModel: 'FIXED' | 'HOURLY' | 'UNKNOWN'
  currencyCode: string | null
  budgetMinimum: number | null
  budgetMaximum: number | null
  sourceReportedUsdExchangeRate: number | null
  publishedAt: string | null
  updatedAt: string | null
  sourceFacts: {
    activeListing: boolean
    freshness: 'CURRENT' | 'STALE' | 'MISSING_TIMESTAMP'
    fixedPrice: boolean
    technologyRelevant: boolean
    staffingRisk: boolean
    budgetAssessment: 'MEETS_MINIMUM' | 'BELOW_MINIMUM' | 'RANGE_REQUIRES_REVIEW' | 'CURRENCY_REQUIRES_REVIEW' | 'UNKNOWN'
    reviewable: boolean
  }
  reviewDraft: FreelancerReviewDraft
}

/**
 * A non-persisted bridge into the existing evidence-first intake workflow.
 * It intentionally has no client identity, contact, AI score, or qualification
 * decision because Freelancer's listing feed does not verify those facts.
 */
export type FreelancerReviewDraft = {
  automaticallyImported: false
  source: {
    sourceType: 'CONNECTOR'
    providerKey: 'Freelancer.com'
    externalId: string
    sourceUrl: string
    evidenceExcerpt: string
  }
  client: { canonicalName: null; website: null; countryCode: null }
  opportunity: {
    title: string
    needSummary: string
    contractType: 'MARKETPLACE'
    valueLowerBoundUsd: number | null
    currencyCode: string | null
    reviewNotes: string[]
  }
}

export type FreelancerListingPage = {
  page: number
  pageSize: number
  totalCount: number | null
  evaluatedCount: number
  excludedFromReviewCount: number
  listings: FreelancerListing[]
}

export class FreelancerDiscoveryDisabledError extends Error {}
export class FreelancerConfigurationError extends Error {}
export class FreelancerProviderError extends Error {}

type FreelancerConfiguration = {
  accessToken: string
  clientSecret: string
  discoveryEnabled: boolean
  platformApproved: boolean
}

type RawProject = {
  id?: unknown
  title?: unknown
  preview_description?: unknown
  description?: unknown
  seo_url?: unknown
  status?: unknown
  frontend_project_status?: unknown
  type?: unknown
  currency?: { code?: unknown; exchange_rate?: unknown } | null
  budget?: { minimum?: unknown; maximum?: unknown } | null
  submitdate?: unknown
  time_updated?: unknown
}

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

function text(value: unknown, maximumLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maximumLength) || null : null
}

function finiteNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function unixTimestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? new Date(value * 1_000).toISOString() : null
}

function projectUrl(id: number, seoUrl: unknown) {
  const path = text(seoUrl, 1_000)
  if (!path) return `${freelancerWebOrigin}/projects/${id}`
  const segments = path.split('/').filter(Boolean).map((segment) => encodeURIComponent(segment))
  return segments.length ? `${freelancerWebOrigin}/projects/${segments.join('/')}` : `${freelancerWebOrigin}/projects/${id}`
}

function configuration(environment = process.env): FreelancerConfiguration {
  return {
    accessToken: environment.FREELANCER_ACCESS_TOKEN?.trim() ?? '',
    clientSecret: environment.FREELANCER_CLIENT_SECRET?.trim() ?? '',
    // Both values must be set by a deliberate, post-approval production change.
    // A credential alone can never enable this integration.
    discoveryEnabled: environment.FREELANCER_DISCOVERY_ENABLED === 'true',
    platformApproved: environment.FREELANCER_PLATFORM_APPROVED === 'true',
  }
}

export function getFreelancerIntegrationReadiness(environment = process.env): FreelancerIntegrationReadiness {
  const configured = configuration(environment)
  const activationRequested = configured.discoveryEnabled || configured.platformApproved
  return {
    status: activationRequested ? 'ACTIVATION_REQUIREMENTS_INCOMPLETE' : 'DISABLED_BY_OWNER',
    mode: 'READ_ONLY_DISCOVERY_PREPARED',
    endpointRegistration: 'COMMENTED_OUT',
    externalCallsEnabled: false,
    accessTokenConfigured: Boolean(configured.accessToken),
    clientSecretConfigured: Boolean(configured.clientSecret),
    message: activationRequested
      ? 'Freelancer discovery remains disabled. Its routes are not registered, and external calls are blocked until platform approval and an explicit deployment authorization.'
      : 'Freelancer read-only discovery code is prepared but disabled. No route is registered, no secret is read, and no external request can run.',
  }
}

function requiredConfiguration(environment = process.env) {
  const configured = configuration(environment)
  if (!configured.discoveryEnabled || !configured.platformApproved) {
    throw new FreelancerDiscoveryDisabledError('Freelancer discovery is disabled by owner policy. No Freelancer API request is permitted.')
  }
  if (!configured.accessToken) {
    throw new FreelancerConfigurationError('Freelancer discovery needs a server-side access token after activation.')
  }
  return configured
}

function hasTechnologySignal(value: string) {
  return /\b(ai|artificial intelligence|automation|workflow|software|web app|web application|api|integration|cloud|data engineering|etl|database|dashboard|analytics|moderni[sz]ation|migration|chatbot|agent)\b/i.test(value)
}

function hasStaffingSignal(value: string) {
  return /\b(staff augmentation|staff aug(?:mentation)?|contract[-\s]?to[-\s]?hire|full[-\s]?time|dedicated (?:developer|engineer|resource)|hourly (?:developer|engineer)|named resource|recruit(?:er|ment)|placement)\b/i.test(value)
}

function budgetAssessment(currencyCode: string | null, minimum: number | null, maximum: number | null, minimumEligibleValue: number) {
  if (minimum === null && maximum === null) return 'UNKNOWN' as const
  if (currencyCode !== 'USD') return 'CURRENCY_REQUIRES_REVIEW' as const
  if (maximum !== null && maximum < minimumEligibleValue) return 'BELOW_MINIMUM' as const
  if (minimum !== null && minimum >= minimumEligibleValue) return 'MEETS_MINIMUM' as const
  return 'RANGE_REQUIRES_REVIEW' as const
}

function listingFreshness(updatedAt: string | null, now: Date) {
  if (!updatedAt) return 'MISSING_TIMESTAMP' as const
  const timestamp = Date.parse(updatedAt)
  if (!Number.isFinite(timestamp)) return 'MISSING_TIMESTAMP' as const
  return now.getTime() - timestamp <= maximumListingAgeMs ? 'CURRENT' as const : 'STALE' as const
}

export function normalizeFreelancerProject(project: RawProject, minimumEligibleValue: number, now = new Date()): FreelancerListing | null {
  const id = finiteNumber(project.id)
  const title = text(project.title, 500)
  if (id === null || !Number.isInteger(id) || !title) return null

  const descriptionPreview = text(project.description ?? project.preview_description, 5_000)
  const sourceText = `${title}\n${descriptionPreview ?? ''}`
  const contractModel = project.type === 'fixed' ? 'FIXED' : project.type === 'hourly' ? 'HOURLY' : 'UNKNOWN'
  const currencyCode = text(project.currency?.code, 12)?.toUpperCase() ?? null
  const budgetMinimum = finiteNumber(project.budget?.minimum)
  const budgetMaximum = finiteNumber(project.budget?.maximum)
  const assessment = budgetAssessment(currencyCode, budgetMinimum, budgetMaximum, minimumEligibleValue)
  const publishedAt = unixTimestamp(project.submitdate)
  const updatedAt = unixTimestamp(project.time_updated) ?? publishedAt
  const sourceStatus = text(project.status, 100)
  const frontEndStatus = text(project.frontend_project_status, 100)
  const activeListing = sourceStatus?.toLowerCase() === 'active' || (sourceStatus === null && frontEndStatus?.toLowerCase() === 'open')
  const freshness = listingFreshness(updatedAt, now)
  const fixedPrice = contractModel === 'FIXED'
  const technologyRelevant = hasTechnologySignal(sourceText)
  const staffingRisk = contractModel === 'HOURLY' || hasStaffingSignal(sourceText)

  const sourceUrl = projectUrl(id, project.seo_url)
  const reviewNotes = [
    'Client organization and decision-maker information are unknown until independently verified.',
    'Confirm independently accepted deliverables and milestone structure before qualification.',
    'This listing has not been added to the Opportunity Queue.',
  ]
  if (currencyCode !== 'USD' && (budgetMinimum !== null || budgetMaximum !== null)) reviewNotes.push('Budget is published in a non-USD currency and requires human verification before applying the USD qualification gate.')
  if (assessment === 'RANGE_REQUIRES_REVIEW') reviewNotes.push('The published budget range overlaps the minimum contract value; verify the agreed fixed-price value before qualification.')

  return {
    id,
    title,
    descriptionPreview,
    sourceUrl,
    status: sourceStatus,
    contractModel,
    currencyCode,
    budgetMinimum,
    budgetMaximum,
    sourceReportedUsdExchangeRate: finiteNumber(project.currency?.exchange_rate),
    publishedAt,
    updatedAt,
    sourceFacts: {
      activeListing,
      freshness,
      fixedPrice,
      technologyRelevant,
      staffingRisk,
      budgetAssessment: assessment,
      // A reviewable record is never automatically persisted. Currency values,
      // scope, client identity, and milestones still require human confirmation.
      reviewable: activeListing && freshness === 'CURRENT' && fixedPrice && technologyRelevant && !staffingRisk && assessment !== 'BELOW_MINIMUM',
    },
    reviewDraft: {
      automaticallyImported: false,
      source: {
        sourceType: 'CONNECTOR', providerKey: 'Freelancer.com', externalId: String(id), sourceUrl,
        evidenceExcerpt: descriptionPreview ?? `Freelancer listing ${id}: ${title}`,
      },
      client: { canonicalName: null, website: null, countryCode: null },
      opportunity: {
        title, needSummary: descriptionPreview ?? 'The public source did not provide a description preview.', contractType: 'MARKETPLACE',
        valueLowerBoundUsd: currencyCode === 'USD' ? budgetMinimum : null, currencyCode, reviewNotes,
      },
    },
  }
}

function parseProjects(payload: unknown): { projects: RawProject[]; totalCount: number | null } {
  if (!payload || typeof payload !== 'object') return { projects: [], totalCount: null }
  const result = (payload as { result?: unknown }).result
  if (!result || typeof result !== 'object') return { projects: [], totalCount: null }
  const projects = Array.isArray((result as { projects?: unknown }).projects) ? (result as { projects: RawProject[] }).projects : []
  return { projects, totalCount: finiteNumber((result as { total_count?: unknown }).total_count) }
}

async function responseJson(response: Response) {
  try { return await response.json() } catch { throw new FreelancerProviderError('Freelancer returned an invalid response body.') }
}

function readHeaders(accessToken: string) {
  return {
    accept: 'application/json',
    'freelancer-oauth-v1': accessToken,
    'user-agent': 'ContractAcquisitionAgent/1.0 (read-only discovery)',
  }
}

/**
 * Future-only read path. It can make requests only after both explicit
 * activation flags are set, and only targets the fixed Freelancer API origin.
 */
export async function listFreelancerListings(
  input: { page?: number; pageSize?: number; minimumEligibleValue: number },
  options: { environment?: NodeJS.ProcessEnv; fetchImplementation?: FetchLike; now?: Date } = {},
): Promise<FreelancerListingPage> {
  const configured = requiredConfiguration(options.environment)
  const page = Math.max(1, Math.floor(input.page ?? 1))
  const pageSize = Math.min(maximumPageSize, Math.max(1, Math.floor(input.pageSize ?? 25)))
  const url = new URL(`${freelancerApiOrigin}/projects/active/`)
  url.searchParams.set('limit', String(pageSize))
  url.searchParams.set('offset', String((page - 1) * pageSize))
  url.searchParams.set('compact', 'true')
  const fetchImplementation = options.fetchImplementation ?? fetch
  const response = await fetchImplementation(url, { method: 'GET', headers: readHeaders(configured.accessToken), signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new FreelancerProviderError(`Freelancer listing request failed with status ${response.status}.`)
  const parsed = parseProjects(await responseJson(response))
  const normalized = parsed.projects.flatMap((project) => {
    const listing = normalizeFreelancerProject(project, input.minimumEligibleValue, options.now)
    return listing ? [listing] : []
  })
  const listings = normalized.filter((listing) => listing.sourceFacts.reviewable)
  return {
    page,
    pageSize,
    totalCount: parsed.totalCount,
    evaluatedCount: normalized.length,
    excludedFromReviewCount: normalized.length - listings.length,
    listings,
  }
}

/** Future-only read path for one listing. No write or communication route exists. */
export async function getFreelancerListing(
  projectId: number,
  options: { environment?: NodeJS.ProcessEnv; fetchImplementation?: FetchLike; minimumEligibleValue: number; now?: Date },
): Promise<FreelancerListing | null> {
  if (!Number.isInteger(projectId) || projectId < 1) throw new FreelancerProviderError('A valid Freelancer project ID is required.')
  const configured = requiredConfiguration(options.environment)
  const url = new URL(`${freelancerApiOrigin}/projects/${projectId}/`)
  url.searchParams.set('compact', 'true')
  const fetchImplementation = options.fetchImplementation ?? fetch
  const response = await fetchImplementation(url, { method: 'GET', headers: readHeaders(configured.accessToken), signal: AbortSignal.timeout(10_000) })
  if (response.status === 404) return null
  if (!response.ok) throw new FreelancerProviderError(`Freelancer listing-detail request failed with status ${response.status}.`)
  const payload = await responseJson(response)
  const result = payload && typeof payload === 'object' ? (payload as { result?: unknown }).result : null
  return result && typeof result === 'object' ? normalizeFreelancerProject(result as RawProject, options.minimumEligibleValue, options.now) : null
}

/**
 * This route registrar is deliberately not called from app.ts. It exists so
 * future activation is a small, reviewed change rather than a rushed rewrite.
 * Both routes are owner-only, GET-only, and preview-only; neither creates an
 * Opportunity, sends a message, bids, posts a project, or edits a milestone.
 */
export function registerFreelancerDiscoveryRoutes(
  app: FastifyInstance,
  input: { getMinimumEligibleValue: () => Promise<number> },
) {
  app.get('/v1/discovery/freelancer/listings', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ page: z.coerce.number().int().min(1).max(10_000).optional(), pageSize: z.coerce.number().int().min(1).max(maximumPageSize).optional() }).safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_FREELANCER_LISTING_FILTER', details: parsed.error.flatten() })
    try {
      return {
        mode: 'PREVIEW_ONLY',
        source: 'Freelancer.com',
        automaticallyImported: false,
        freshnessWindowDays: 30,
        listings: await listFreelancerListings({ ...parsed.data, minimumEligibleValue: await input.getMinimumEligibleValue() }),
      }
    } catch (error) {
      if (error instanceof FreelancerDiscoveryDisabledError) return reply.code(503).send({ error: 'FREELANCER_DISCOVERY_DISABLED', message: error.message })
      if (error instanceof FreelancerConfigurationError) return reply.code(503).send({ error: 'FREELANCER_CONFIGURATION_REQUIRED', message: error.message })
      if (error instanceof FreelancerProviderError) return reply.code(502).send({ error: 'FREELANCER_UNAVAILABLE', message: error.message })
      throw error
    }
  })

  app.get('/v1/discovery/freelancer/listings/:projectId', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ projectId: z.coerce.number().int().min(1).max(9_999_999_999) }).safeParse(request.params)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_FREELANCER_PROJECT_ID', details: parsed.error.flatten() })
    try {
      const listing = await getFreelancerListing(parsed.data.projectId, { minimumEligibleValue: await input.getMinimumEligibleValue() })
      return listing ? { mode: 'PREVIEW_ONLY', automaticallyImported: false, listing } : reply.code(404).send({ error: 'FREELANCER_LISTING_NOT_FOUND' })
    } catch (error) {
      if (error instanceof FreelancerDiscoveryDisabledError) return reply.code(503).send({ error: 'FREELANCER_DISCOVERY_DISABLED', message: error.message })
      if (error instanceof FreelancerConfigurationError) return reply.code(503).send({ error: 'FREELANCER_CONFIGURATION_REQUIRED', message: error.message })
      if (error instanceof FreelancerProviderError) return reply.code(502).send({ error: 'FREELANCER_UNAVAILABLE', message: error.message })
      throw error
    }
  })
}
