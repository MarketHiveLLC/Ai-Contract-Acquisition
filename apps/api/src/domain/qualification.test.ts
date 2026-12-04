import { describe, expect, it } from 'vitest'
import { qualify } from './qualification.js'

const eligible = { contractType: 'REFERRAL' as const, valueLowerBound: 15_000, capabilitySupported: true, milestoneReady: true, duplicateActivePursuit: false, sourceSufficient: true }

describe('qualification', () => {
  it('permanently excludes staffing work', () => expect(qualify({ ...eligible, contractType: 'STAFFING' })).toMatchObject({ eligible: false, code: 'STAFFING_EXCLUDED' }))
  it('requires at least the configured default minimum value', () => expect(qualify({ ...eligible, valueLowerBound: 14_999 }).code).toBe('BELOW_MINIMUM_VALUE'))
  it('holds an unknown budget for research without manufacturing a value', () => expect(qualify({ ...eligible, valueLowerBound: null })).toMatchObject({ eligible: false, code: 'VALUE_UNVERIFIED' }))
  it('uses a configured lower threshold instead of the default', () => {
    expect(qualify({ ...eligible, valueLowerBound: 8_000, minimumContractValue: 7_500 })).toMatchObject({
      eligible: true,
      code: 'QUALIFIED',
      minimumContractValue: 7_500,
    })
  })
  it('accepts an eligible qualified referral', () => expect(qualify(eligible)).toMatchObject({ eligible: true, code: 'QUALIFIED', minimumContractValue: 15_000 }))
})
