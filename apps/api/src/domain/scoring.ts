import type { ContractType } from './qualification.js'

export const scoreWeights = { economics: 25, capabilityFit: 20, clientAccess: 15, contractType: 15, scopeQuality: 10, timing: 10, riskConfidence: 5 } as const
const typeRatings: Record<Exclude<ContractType, 'STAFFING'>, number> = { REFERRAL: 5, DIRECT_PRIVATE: 4.5, PRIVATE_RFP: 4, MARKETPLACE: 3, SUBCONTRACT: 2 }
type Dimension = Exclude<keyof typeof scoreWeights, 'contractType'>
export type ScoreInput = { contractType: ContractType; ratings: Record<Dimension, number> }

export function contractTypeRating(contractType: ContractType) { return contractType === 'STAFFING' ? 0 : typeRatings[contractType] }

export function score(input: ScoreInput) {
  if (input.contractType === 'STAFFING') return { total: null, grade: 'DISQUALIFIED' as const, recommendation: 'Reject or correct the contract type.' }
  const values = { ...input.ratings, contractType: contractTypeRating(input.contractType) }
  for (const value of Object.values(values)) if (value < 0 || value > 5) throw new Error('Ratings must be between 0 and 5.')
  const total = Math.round(Object.entries(scoreWeights).reduce((sum, [key, weight]) => sum + (values[key as keyof typeof values] / 5) * weight, 0) * 100) / 100
  const grade = total >= 80 ? 'A' : total >= 65 ? 'B' : 'C'
  return { total, grade, recommendation: grade === 'A' ? 'Pursue after hard gates and user review.' : grade === 'B' ? 'Pursue selectively or resolve the weakest dimension.' : 'Research further or nurture.' }
}
