import { describe, expect, it } from 'vitest'
import { isManualResearchOnlyDiscoverySource, isProhibitedDiscoverySource } from './discovery-policy.js'

describe('discovery source policy', () => {
  it('prevents Upwork from being reintroduced through URLs or provider names', () => {
    expect(isProhibitedDiscoverySource('https://www.upwork.com/nx/search/jobs/')).toBe(true)
    expect(isProhibitedDiscoverySource('api.upwork.com')).toBe(true)
    expect(isProhibitedDiscoverySource('Upwork Marketplace')).toBe(true)
  })

  it('does not block approved private-sector source hosts', () => {
    expect(isProhibitedDiscoverySource('https://developerbay.com/marketplace')).toBe(false)
    expect(isProhibitedDiscoverySource('https://www.asklegate.co/for-consultants')).toBe(false)
  })

  it('permits LinkedIn only as human-led research, never as an automated source', () => {
    expect(isManualResearchOnlyDiscoverySource('https://www.linkedin.com/jobs')).toBe(true)
    expect(isManualResearchOnlyDiscoverySource('linkedin sales navigator')).toBe(true)
    expect(isManualResearchOnlyDiscoverySource('https://developerbay.com/marketplace')).toBe(false)
  })
})
