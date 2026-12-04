import { describe, expect, it } from 'vitest'
import { getOrganizationVerificationReadiness } from './organization-verification.js'

describe('organization-verification readiness', () => {
  it('keeps enrichment disabled by default and labels it as non-discovery', () => {
    const readiness = getOrganizationVerificationReadiness({})
    expect(readiness.companiesHouse).toMatchObject({ status: 'NOT_CONFIGURED', coverage: 'UNITED_KINGDOM', message: expect.stringContaining('never an opportunity-discovery feed') })
    expect(readiness.openCorporates.status).toBe('NOT_CONFIGURED')
  })

  it('reports configured keys without exposing them', () => {
    const readiness = getOrganizationVerificationReadiness({ COMPANIES_HOUSE_API_KEY: 'companies-secret', OPENCORPORATES_API_KEY: 'open-secret' })
    expect(readiness.companiesHouse.status).toBe('API_KEY_CONFIGURED')
    expect(readiness.openCorporates.status).toBe('API_KEY_CONFIGURED')
    expect(JSON.stringify(readiness)).not.toContain('secret')
  })
})
