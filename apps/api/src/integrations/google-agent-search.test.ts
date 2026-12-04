import { describe, expect, it } from 'vitest'
import { getGoogleAgentSearchReadiness, limitGoogleAgentSearchPreview } from './google-agent-search.js'

describe('Google Agent Search readiness', () => {
  it('fails closed when no server configuration exists', () => {
    expect(getGoogleAgentSearchReadiness({})).toEqual({
      status: 'NOT_CONFIGURED', mode: 'CURATED_WEBSITE_SEARCH', projectConfigured: false, searchAppConfigured: false, serviceCredentialConfigured: false,
      message: expect.stringContaining('No external search is running.'),
    })
  })

  it('reports readiness without returning the credential path or other secret values', () => {
    const readiness = getGoogleAgentSearchReadiness({
      GOOGLE_AGENT_SEARCH_PROJECT_ID: 'contract-acquisition-agent', GOOGLE_AGENT_SEARCH_APP_ID: 'private-contract-sources', GOOGLE_APPLICATION_CREDENTIALS: '/secure/service-account.json',
    })
    expect(readiness).toMatchObject({ status: 'READY_FOR_PREVIEW', projectConfigured: true, searchAppConfigured: true, serviceCredentialConfigured: true })
    expect(JSON.stringify(readiness)).not.toContain('service-account.json')
  })

  it('supports workload identity or another application-default credential without a key file', () => {
    expect(getGoogleAgentSearchReadiness({
      GOOGLE_AGENT_SEARCH_PROJECT_ID: 'contract-acquisition-agent', GOOGLE_AGENT_SEARCH_APP_ID: 'private-contract-sources', GOOGLE_AGENT_SEARCH_USE_APPLICATION_DEFAULT_CREDENTIALS: 'true',
    }).status).toBe('READY_FOR_PREVIEW')
  })

  it('keeps preview results within the owner-approved website patterns', () => {
    const preview = limitGoogleAgentSearchPreview({
      query: 'automation project',
      results: [
        { id: 'allowed', title: 'Allowed', url: 'https://rfp.example.com/projects/automation', snippet: null },
        { id: 'blocked', title: 'Blocked', url: 'https://staffing.example.com/contracts/automation', snippet: null },
        { id: 'staffing-content', title: 'Staff augmentation delivery team', url: 'https://rfp.example.com/projects/team', snippet: null },
      ],
    }, ['https://rfp.example.com/projects'])
    expect(preview.results.map((result) => result.id)).toEqual(['allowed'])
  })
})
