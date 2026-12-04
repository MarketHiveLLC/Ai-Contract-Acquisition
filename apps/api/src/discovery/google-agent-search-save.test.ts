import { describe, expect, it } from 'vitest'
import { discoveryFromGoogleAgentSearchCandidate } from './google-agent-search-save.js'

describe('Google Agent Search queue intake', () => {
  it('creates a complete, explicitly unverified discovery record without inventing buyer or commercial facts', () => {
    const input = discoveryFromGoogleAgentSearchCandidate({
      id: 'listing-42',
      title: 'AI workflow modernization project',
      url: 'https://marketplace.example/projects/42',
      snippet: 'Seeking an implementation partner.',
      matchedTerms: ['AI automation implementation'],
    }, { id: 'source-1', name: 'Approved Marketplace', category: 'MARKETPLACE' })

    expect(input).toMatchObject({
      source: { sourceType: 'MARKETPLACE', providerKey: 'Approved Marketplace', externalId: 'google-agent-search:source-1:listing-42', sourceUrl: 'https://marketplace.example/projects/42' },
      client: { canonicalName: 'Unverified organization (marketplace.example; result listing-42)' },
      opportunity: {
        title: 'AI workflow modernization project', contractType: 'MARKETPLACE', estimatedValue: null, valueLowerBound: null, jurisdiction: null,
        capabilitySupported: false, milestoneReady: false, sourceSufficient: false,
        ratings: { economics: 0, capabilityFit: 0, clientAccess: 0, scopeQuality: 0, timing: 0, riskConfidence: 0 },
      },
    })
    expect(input.source.evidenceExcerpt).toContain('Matched search terms: AI automation implementation')
    expect(input.opportunity.needSummary).toContain('Unverified:')
  })
})
