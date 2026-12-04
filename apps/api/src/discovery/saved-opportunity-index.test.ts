import { describe, expect, it } from 'vitest'
import { canonicalOpportunitySourceUrl, isSavedOpportunitySource } from './saved-opportunity-index.js'

describe('saved opportunity source index', () => {
  it('matches the same listing after fragment, tracking, and query-order changes', () => {
    const stored = canonicalOpportunitySourceUrl('https://Example.com/projects/42?b=2&utm_source=search&a=1#details')
    expect(stored).toBe('https://example.com/projects/42?a=1&b=2')
    expect(isSavedOpportunitySource(new Set([stored!]), 'https://example.com/projects/42?a=1&b=2&gclid=tracking')).toBe(true)
  })

  it('does not treat an invalid URL as a known opportunity', () => {
    expect(canonicalOpportunitySourceUrl('not a URL')).toBeNull()
    expect(isSavedOpportunitySource(new Set(), 'not a URL')).toBe(false)
  })
})
