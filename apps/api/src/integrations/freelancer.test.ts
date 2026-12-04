import { describe, expect, it, vi } from 'vitest'
import { FreelancerDiscoveryDisabledError, getFreelancerIntegrationReadiness, getFreelancerListing, listFreelancerListings, normalizeFreelancerProject } from './freelancer.js'

const activatedEnvironment = {
  FREELANCER_DISCOVERY_ENABLED: 'true',
  FREELANCER_PLATFORM_APPROVED: 'true',
  FREELANCER_ACCESS_TOKEN: 'test-access-token',
}

describe('Freelancer discovery preparation', () => {
  it('is disabled by default and never exposes credential values', () => {
    const readiness = getFreelancerIntegrationReadiness({ FREELANCER_ACCESS_TOKEN: 'very-secret', FREELANCER_CLIENT_SECRET: 'another-secret' })
    expect(readiness).toMatchObject({ status: 'DISABLED_BY_OWNER', endpointRegistration: 'COMMENTED_OUT', externalCallsEnabled: false, accessTokenConfigured: true, clientSecretConfigured: true })
    expect(JSON.stringify(readiness)).not.toContain('very-secret')
    expect(JSON.stringify(readiness)).not.toContain('another-secret')
  })

  it('fails closed before it can invoke a fetch implementation', async () => {
    const request = vi.fn()
    await expect(listFreelancerListings({ minimumEligibleValue: 15_000 }, { fetchImplementation: request })).rejects.toBeInstanceOf(FreelancerDiscoveryDisabledError)
    expect(request).not.toHaveBeenCalled()
  })

  it('normalizes a fixed-price technology listing without treating it as an opportunity record', () => {
    const listing = normalizeFreelancerProject({
      id: 123, title: 'AI workflow automation implementation', type: 'fixed', seo_url: 'ai/AI-Workflow-Automation', status: 'active',
      preview_description: 'Build a fixed-price workflow automation service with milestone delivery.',
      currency: { code: 'USD', exchange_rate: 1 }, budget: { minimum: 20_000, maximum: 30_000 }, submitdate: 1_793_836_700, time_updated: 1_793_836_800,
    }, 15_000, new Date('2026-11-04T00:00:00.000Z'))
    expect(listing).toMatchObject({ id: 123, contractModel: 'FIXED', currencyCode: 'USD', budgetMinimum: 20_000, sourceUrl: 'https://www.freelancer.com/projects/ai/AI-Workflow-Automation' })
    expect(listing?.sourceFacts).toEqual({ activeListing: true, freshness: 'CURRENT', fixedPrice: true, technologyRelevant: true, staffingRisk: false, budgetAssessment: 'MEETS_MINIMUM', reviewable: true })
    expect(listing?.reviewDraft).toMatchObject({ automaticallyImported: false, source: { sourceType: 'CONNECTOR', providerKey: 'Freelancer.com', externalId: '123' }, client: { canonicalName: null }, opportunity: { contractType: 'MARKETPLACE', valueLowerBoundUsd: 20_000 } })
  })

  it('rejects hourly and staffing-like listing previews from reviewable results', () => {
    const listing = normalizeFreelancerProject({ id: 124, title: 'Dedicated hourly developer needed', status: 'active', type: 'hourly', budget: { minimum: 100, maximum: 200 }, currency: { code: 'USD' }, time_updated: 1_793_836_800 }, 15_000, new Date('2026-11-04T00:00:00.000Z'))
    expect(listing?.sourceFacts).toMatchObject({ activeListing: true, freshness: 'CURRENT', fixedPrice: false, staffingRisk: true, budgetAssessment: 'BELOW_MINIMUM', reviewable: false })
  })

  it('holds stale or closed listings out of the future review list', () => {
    const listing = normalizeFreelancerProject({ id: 130, title: 'AI automation project', status: 'closed', type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 20_000, maximum: 30_000 }, time_updated: 1_780_000_000 }, 15_000, new Date('2026-11-04T00:00:00.000Z'))
    expect(listing?.sourceFacts).toMatchObject({ activeListing: false, freshness: 'STALE', reviewable: false })
  })

  it('uses the fixed official listing endpoint and a read-only GET after future activation', async () => {
    const fetchImplementation = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toContain('https://www.freelancer.com/api/projects/0.1/projects/active/')
      expect(String(input)).toContain('limit=10')
      expect(init?.method).toBe('GET')
      expect(init?.headers).toMatchObject({ 'freelancer-oauth-v1': 'test-access-token' })
      return new Response(JSON.stringify({ result: { total_count: 1, projects: [{ id: 125, title: 'Custom software project', status: 'active', type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 15_000, maximum: 20_000 }, time_updated: 1_793_836_800 }] } }), { status: 200 })
    })
    const page = await listFreelancerListings({ pageSize: 10, minimumEligibleValue: 15_000 }, { environment: activatedEnvironment, fetchImplementation, now: new Date('2026-11-04T00:00:00.000Z') })
    expect(page).toMatchObject({ page: 1, pageSize: 10, totalCount: 1, evaluatedCount: 1, excludedFromReviewCount: 0 })
    expect(page.listings).toHaveLength(1)
  })

  it('uses a numeric project id for a future detail request', async () => {
    const fetchImplementation = vi.fn(async (input: string | URL) => {
      expect(String(input)).toContain('/projects/126/')
      return new Response(JSON.stringify({ result: { id: 126, title: 'Data integration implementation', status: 'active', type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 25_000, maximum: 30_000 }, time_updated: 1_793_836_800 } }), { status: 200 })
    })
    const listing = await getFreelancerListing(126, { environment: activatedEnvironment, fetchImplementation, minimumEligibleValue: 15_000, now: new Date('2026-11-04T00:00:00.000Z') })
    expect(listing?.id).toBe(126)
  })
})
