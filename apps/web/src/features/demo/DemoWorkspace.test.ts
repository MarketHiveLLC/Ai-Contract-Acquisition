import { describe, expect, it } from 'vitest'
import { createDemoState, demoSessionStorageKey } from './DemoWorkspace.js'

describe('portfolio demo workspace', () => {
  it('seeds only plainly synthetic, bounded sample data', () => {
    const state = createDemoState(1_000)
    expect(state.expiresAt).toBe(14_401_000)
    expect(state.opportunities).toHaveLength(3)
    expect(state.opportunities.every((opportunity) => opportunity.title.startsWith('Sample:'))).toBe(true)
    expect(state.opportunities.every((opportunity) => opportunity.clientName.includes('(Sample)'))).toBe(true)
    expect(state.candidatesAdded).toEqual([])
  })

  it('uses a dedicated browser-session storage namespace', () => {
    expect(demoSessionStorageKey).toBe('acquire.demo-workspace.v1')
  })
})
