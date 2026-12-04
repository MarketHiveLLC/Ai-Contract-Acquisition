export const pursuitStages = ['QUALIFIED', 'CONTACT_READY', 'CONTACTED', 'ENGAGED', 'DISCOVERY_SCHEDULED', 'DISCOVERY_COMPLETE', 'PROPOSAL_DRAFT', 'PROPOSAL_SENT', 'NEGOTIATION', 'SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED'] as const
export type PursuitStage = (typeof pursuitStages)[number]

const active = new Set<PursuitStage>(['QUALIFIED', 'CONTACT_READY', 'CONTACTED', 'ENGAGED', 'DISCOVERY_SCHEDULED', 'DISCOVERY_COMPLETE', 'PROPOSAL_DRAFT', 'PROPOSAL_SENT', 'NEGOTIATION'])
const allowedTransitions: Record<PursuitStage, readonly PursuitStage[]> = {
  QUALIFIED: ['CONTACT_READY', 'NURTURE', 'DISQUALIFIED'], CONTACT_READY: ['CONTACTED', 'NURTURE', 'DISQUALIFIED'],
  CONTACTED: ['ENGAGED', 'NO_RESPONSE', 'NURTURE', 'DISQUALIFIED'], ENGAGED: ['DISCOVERY_SCHEDULED', 'PROPOSAL_DRAFT', 'LOST', 'NURTURE'],
  DISCOVERY_SCHEDULED: ['DISCOVERY_COMPLETE', 'NO_RESPONSE', 'LOST'], DISCOVERY_COMPLETE: ['PROPOSAL_DRAFT', 'LOST', 'NURTURE'],
  PROPOSAL_DRAFT: ['PROPOSAL_SENT', 'LOST', 'NURTURE'], PROPOSAL_SENT: ['NEGOTIATION', 'NO_RESPONSE', 'LOST'],
  NEGOTIATION: ['SIGNED', 'LOST', 'NURTURE'], NURTURE: ['CONTACT_READY', 'LOST', 'DISQUALIFIED'], NO_RESPONSE: ['CONTACT_READY', 'NURTURE', 'LOST'],
  SIGNED: [], LOST: [], WITHDRAWN: [], DISQUALIFIED: [],
}

export function allowedNextStages(stage: PursuitStage) { return allowedTransitions[stage] }
export function validatePursuitTransition(input: { currentStage?: PursuitStage; nextStage: PursuitStage; nextAction: string; signedEvidence?: boolean }) {
  if (input.currentStage && !allowedTransitions[input.currentStage].includes(input.nextStage)) throw new Error(`Cannot transition from ${input.currentStage} to ${input.nextStage}.`)
  if (active.has(input.nextStage) && !input.nextAction.trim()) throw new Error('Every active pursuit requires a next action.')
  if (input.nextStage === 'SIGNED' && !input.signedEvidence) throw new Error('Signed requires accepted proposal or signed-document evidence.')
}
