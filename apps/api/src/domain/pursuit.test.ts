import { describe, expect, it } from 'vitest'
import { allowedNextStages, validatePursuitTransition } from './pursuit.js'
describe('pursuit transitions', () => {
  it('requires a next action for active work', () => expect(() => validatePursuitTransition({ nextStage: 'ENGAGED', nextAction: '' })).toThrow('next action'))
  it('requires evidence before Signed', () => expect(() => validatePursuitTransition({ nextStage: 'SIGNED', nextAction: '' })).toThrow('evidence'))
  it('only permits documented stage transitions', () => {
    expect(allowedNextStages('QUALIFIED')).toContain('CONTACT_READY')
    expect(() => validatePursuitTransition({ currentStage: 'QUALIFIED', nextStage: 'PROPOSAL_SENT', nextAction: 'Send it' })).toThrow('Cannot transition')
  })
})
