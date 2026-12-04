import { describe, expect, it } from 'vitest'
import { score } from './scoring.js'
const ratings = { economics: 4, capabilityFit: 4, clientAccess: 4, scopeQuality: 4, timing: 4, riskConfidence: 4 }
describe('priority scoring', () => {
  it('uses the required seven weighted dimensions', () => expect(score({ contractType: 'REFERRAL', ratings }).total).toBe(83))
  it('does not assign a numeric priority to staffing', () => expect(score({ contractType: 'STAFFING', ratings }).total).toBeNull())
})
