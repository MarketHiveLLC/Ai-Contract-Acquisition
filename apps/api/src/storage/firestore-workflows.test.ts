import { describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase-admin/firestore'
import { createFirestoreProposal, advanceFirestoreProposalLifecycle, listFirestoreProposals } from './firestore-proposals.js'
import { addFirestoreOpportunityNote, approveFirestoreOpportunity, completeFirestoreTask, createFirestoreContact, createFirestoreResearchTask, createFirestoreTask, FirestoreOpportunityApprovalError, FirestoreOpportunityRemovalError, FirestoreOpportunityReviewError, removeFirestoreOpportunityFromQueue, requalifyFirestoreOpportunity, setFirestoreOpportunityReviewState, transitionFirestorePursuit, verifyFirestoreContact } from './firestore-workflows.js'

type Data = Record<string, unknown>
class FakeFirestore {
  readonly records = new Map<string, Data>()
  doc(path: string) { return { path, id: path.split('/').at(-1)!, get: async () => this.snapshot(path) } }
  collection(name: string) {
    const query = { where: () => query, limit: () => query, get: async () => ({ docs: [...this.records.entries()].filter(([path]) => path.startsWith(`${name}/`) && path.split('/').length === 2).map(([path, data]) => ({ id: path.split('/')[1], data: () => data, get: (field: string) => data[field] })), empty: ![...this.records.keys()].some((path) => path.startsWith(`${name}/`) && path.split('/').length === 2) }) }
    return query
  }
  async runTransaction<T>(callback: (transaction: { get: (target: { path?: string; get?: () => Promise<unknown> }) => Promise<unknown>; set: (target: { path: string }, data: Data, options?: { merge?: boolean }) => void }) => Promise<T>) {
    return callback({ get: async (target) => target.path ? this.snapshot(target.path) : target.get!(), set: (target, data, options) => this.records.set(target.path, options?.merge ? { ...this.records.get(target.path), ...data } : data) })
  }
  private snapshot(path: string) { const data = this.records.get(path); return { id: path.split('/').at(-1)!, exists: Boolean(data), data: () => data, get: (field: string) => data?.[field] } }
}

const identity = { subject: 'owner', email: 'andrew@hashalliance.app', emailVerified: true }
function database() {
  const database = new FakeFirestore()
  database.records.set('clients/client-1', { canonicalName: 'Acme' })
  database.records.set('opportunities/opportunity-1', { clientId: 'client-1', contractType: 'REFERRAL', title: 'Modernization' })
  database.records.set('pursuits/pursuit-1', { opportunityId: 'opportunity-1', currentStage: 'QUALIFIED', estimatedValue: 30_000, nextAction: 'Research', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' })
  return database
}

function reviewDatabase() {
  const database = new FakeFirestore()
  database.records.set('clients/client-review', { canonicalName: 'Reviewed Private Client' })
  database.records.set('opportunities/opportunity-review', { clientId: 'client-review', contractType: 'PRIVATE_RFP', title: 'Fixed-price automation', status: 'NEW', estimatedValue: 40_000, valueLowerBound: 40_000, latestQualificationId: 'qualification-review' })
  database.records.set('qualifications/qualification-review', { opportunityId: 'opportunity-review', eligible: true, result: { code: 'QUALIFIED' } })
  return database
}

describe('Firestore operational workflows', () => {
  it('records notes, tasks, transitions, and a rate-safe proposal lifecycle', async () => {
    const fake = database(); const db = fake as unknown as Firestore
    const task = await createFirestoreTask(db, { pursuitId: 'pursuit-1', title: 'Review scope' }, identity)
    await expect(completeFirestoreTask(db, task.id, identity)).resolves.toMatchObject({ id: task.id })
    await expect(addFirestoreOpportunityNote(db, 'opportunity-1', 'Client requested milestone options.', identity)).resolves.toHaveProperty('id')
    await expect(transitionFirestorePursuit(db, { pursuitId: 'pursuit-1', nextStage: 'CONTACT_READY', nextAction: 'Request introduction' }, identity)).resolves.toMatchObject({ previousStage: 'QUALIFIED', currentStage: 'CONTACT_READY' })
    const proposal = await createFirestoreProposal(db, { pursuitId: 'pursuit-1', clientLegalName: 'Acme, Inc.', currency: 'USD', validityDays: 30, milestones: [{ objective: 'Automate reviews', deliverables: ['Workflow'], acceptanceCriteria: ['Reviewed'], internalHours: 20, reserveAmount: 0, thirdPartyCost: 0, clientAmount: 30_000, paymentTrigger: 'On acceptance' }] }, identity)
    await advanceFirestoreProposalLifecycle(db, proposal.id, 'SENT', identity); await advanceFirestoreProposalLifecycle(db, proposal.id, 'ACCEPTED', identity); await advanceFirestoreProposalLifecycle(db, proposal.id, 'CONTRACT_RECORDED', identity)
    const listed = await listFirestoreProposals(db)
    expect(listed).toEqual([expect.objectContaining({ id: proposal.id, clientTotal: 30_000, contractRecorded: true })])
    expect(JSON.stringify(listed)).not.toContain('internalHours')
  })

  it('uses a non-PII document ID for contact-method uniqueness checks', async () => {
    const fake = database(); const db = fake as unknown as Firestore
    await createFirestoreContact(db, { clientId: 'client-1', fullName: 'Jordan Lee', email: 'Jordan.Lee@example.com' }, identity)
    const keyPaths = [...fake.records.keys()].filter((path) => path.startsWith('contactPointKeys/'))
    expect(keyPaths).toHaveLength(1)
    expect(keyPaths[0]).toMatch(/^contactPointKeys\/[a-f0-9]{64}$/)
    expect(keyPaths[0]).not.toContain('jordan')
  })

  it('records contact verification with provenance without granting outreach permission', async () => {
    const fake = database(); const db = fake as unknown as Firestore
    const contact = await createFirestoreContact(db, { clientId: 'client-1', fullName: 'Jordan Lee', email: 'Jordan.Lee@example.com' }, identity)
    await expect(verifyFirestoreContact(db, { clientId: 'client-1', contactId: contact.id, provenanceNote: 'Verified on the organization website on 2026-11-03.' }, identity)).resolves.toMatchObject({ id: contact.id, verificationStatus: 'VERIFIED' })
    expect(fake.records.get(`contacts/${contact.id}`)).toMatchObject({ verificationStatus: 'VERIFIED' })
    expect(JSON.stringify(fake.records.get(`contacts/${contact.id}`))).not.toContain('DIRECT_CONTACT_AUTHORIZED')
  })

  it('appends evidence-backed research, recalculates qualification, and keeps approval separate', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    const result = await requalifyFirestoreOpportunity(db, 'opportunity-review', {
      evidenceExcerpt: 'The published private RFP confirms a $40,000 fixed-price project with milestone acceptance.',
      sourceUrl: 'https://example.com/private-rfp', estimatedValue: 40_000, valueLowerBound: 40_000, jurisdiction: 'United States',
      capabilitySupported: true, milestoneReady: true, sourceSufficient: true,
      ratings: { economics: 4, capabilityFit: 4, clientAccess: 3, scopeQuality: 4, timing: 3, riskConfidence: 3 }, nextAction: 'Review decision-maker and permitted response method',
    }, identity)
    expect(result).toMatchObject({ opportunityId: 'opportunity-review', status: 'NEW', qualification: { eligible: true, code: 'QUALIFIED' } })
    expect(fake.records.get('opportunities/opportunity-review')).toMatchObject({ status: 'NEW', latestQualificationId: expect.any(String), valueLowerBound: 40_000 })
    expect([...fake.records.keys()].some((path) => path.startsWith('researchRevisions/'))).toBe(true)
    expect([...fake.records.values()].some((record) => record.activityType === 'OPPORTUNITY_REQUALIFIED')).toBe(true)
    expect([...fake.records.keys()].some((path) => path.startsWith('pursuits/'))).toBe(false)
  })

  it('allows an auditable internal task while an opportunity is still in research', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    const task = await createFirestoreResearchTask(db, { opportunityId: 'opportunity-review', title: 'Verify budget and milestone acceptance criteria' }, identity)
    await expect(completeFirestoreTask(db, task.id, identity)).resolves.toMatchObject({ id: task.id })
    expect([...fake.records.values()].some((record) => record.activityType === 'RESEARCH_TASK_COMPLETED')).toBe(true)
  })

  it('requires an explicit approval before a reviewed discovery becomes a pursuit', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    const approval = await approveFirestoreOpportunity(db, { opportunityId: 'opportunity-review', nextAction: 'Confirm decision-maker and outreach permission' }, identity)
    expect(approval).toMatchObject({ opportunityId: 'opportunity-review', currentStage: 'QUALIFIED' })
    expect(fake.records.get('opportunities/opportunity-review')).toMatchObject({ status: 'QUALIFIED', approvedBy: 'owner' })
    expect(fake.records.get(`pursuitKeys/opportunity-review`)).toMatchObject({ pursuitId: approval.pursuitId })
    expect([...fake.records.values()].some((record) => record.activityType === 'OPPORTUNITY_APPROVED' && record.pursuitId === approval.pursuitId)).toBe(true)
    await expect(approveFirestoreOpportunity(db, { opportunityId: 'opportunity-review', nextAction: 'Try a second approval' }, identity)).rejects.toBeInstanceOf(FirestoreOpportunityApprovalError)
  })

  it('records an auditable rejection reason without creating a pursuit', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    await expect(setFirestoreOpportunityReviewState(db, { opportunityId: 'opportunity-review', reviewState: 'REJECTED' }, identity)).rejects.toBeInstanceOf(FirestoreOpportunityReviewError)
    const result = await setFirestoreOpportunityReviewState(db, { opportunityId: 'opportunity-review', reviewState: 'REJECTED', reason: 'Deadline is too short for an independently accepted delivery.' }, identity)
    expect(result).toMatchObject({ previousState: 'NEW', reviewState: 'REJECTED' })
    expect(fake.records.get('opportunities/opportunity-review')).toMatchObject({ status: 'REJECTED', reviewStateReason: 'Deadline is too short for an independently accepted delivery.' })
    expect([...fake.records.keys()].some((path) => path.startsWith('pursuits/'))).toBe(false)
  })

  it('removes an unpursued opportunity from operational views while retaining an audit trail', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    const removal = await removeFirestoreOpportunityFromQueue(db, 'opportunity-review', identity)
    expect(removal).toMatchObject({ opportunityId: 'opportunity-review', removedAt: expect.any(String) })
    expect(fake.records.get('opportunities/opportunity-review')).toMatchObject({ deletedAt: expect.any(String), deletedBy: 'owner' })
    expect([...fake.records.values()].some((record) => record.activityType === 'OPPORTUNITY_REMOVED_FROM_QUEUE')).toBe(true)
    expect([...fake.records.values()].some((record) => record.eventType === 'opportunity.removed_from_queue')).toBe(true)
  })

  it('refuses to remove an opportunity that has a sales pipeline record', async () => {
    const fake = reviewDatabase(); const db = fake as unknown as Firestore
    fake.records.set('pursuitKeys/opportunity-review', { pursuitId: 'pursuit-1' })
    await expect(removeFirestoreOpportunityFromQueue(db, 'opportunity-review', identity)).rejects.toBeInstanceOf(FirestoreOpportunityRemovalError)
  })
})
