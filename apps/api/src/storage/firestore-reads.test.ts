import { describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase-admin/firestore'
import { getFirestoreClientProfile, getFirestoreOpportunityDetail, getFirestoreTodayDashboard, listFirestoreClients, listFirestoreOpportunities, listFirestorePursuits, listFirestoreSavedOpportunitySourceUrls } from './firestore-reads.js'

type StoredDocument = Record<string, unknown>

class FakeFirestore {
  constructor(readonly records: Record<string, StoredDocument>) {}

  doc(path: string) {
    const value = this.records[path]
    return { id: path.split('/').at(-1)!, get: async () => ({ id: path.split('/').at(-1)!, exists: Boolean(value), data: () => value }) }
  }

  collection(name: string) {
    return {
      limit: () => ({ get: async () => ({ docs: Object.entries(this.records).filter(([path]) => path.startsWith(`${name}/`) && path.split('/').length === 2).map(([path, value]) => ({ id: path.split('/')[1], data: () => value })) }) }),
    }
  }
}

const records: Record<string, StoredDocument> = {
  'clients/client-1': { canonicalName: 'Acme Private', website: 'https://acme.example', countryCode: 'US', industry: 'Software', verificationStatus: 'UNVERIFIED', createdAt: '2026-11-01T00:00:00.000Z' },
  'contacts/contact-1': { clientId: 'client-1', fullName: 'Casey Buyer', roleTitle: 'VP Product', email: 'casey@acme.example', phone: null, verificationStatus: 'UNVERIFIED', createdAt: '2026-11-01T00:00:00.000Z' },
  'sourceRecords/source-1': { sourceType: 'REFERRAL', providerKey: 'manual_referral', externalId: 'manual-1', receivedAt: '2026-11-01T00:00:00.000Z' },
  'evidence/evidence-1': { sourceRecordId: 'source-1', excerpt: 'Fixed-price automation work.', sourceUrl: null, capturedAt: '2026-11-01T00:00:00.000Z' },
  'referrals/referral-1': { clientId: 'client-1', contactId: 'contact-1', referrerName: 'Trusted Referrer', referrerOrganization: null, relationshipStrength: 'TRUSTED', introductionStatus: 'DIRECT_CONTACT_AUTHORIZED', relationshipNotes: 'Prior client', createdAt: '2026-11-01T00:00:00.000Z' },
  'opportunities/opportunity-1': { sourceRecordId: 'source-1', clientId: 'client-1', title: 'Workflow modernization', needSummary: 'Milestone-based automation.', contractType: 'REFERRAL', estimatedValue: 50_000, valueLowerBound: 50_000, jurisdiction: 'US', status: 'QUALIFIED', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' },
  'opportunities/opportunity-staffing': { sourceRecordId: 'source-1', clientId: 'client-1', title: 'Contract engineer', needSummary: 'Staffing request.', contractType: 'STAFFING', estimatedValue: 90_000, valueLowerBound: 90_000, status: 'DISQUALIFIED', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' },
  'opportunities/opportunity-removed': { sourceRecordId: 'source-1', clientId: 'client-1', title: 'Removed private work', needSummary: 'Removed from queue.', contractType: 'PRIVATE_RFP', estimatedValue: 40_000, valueLowerBound: 40_000, status: 'RESEARCHING', deletedAt: '2026-11-02T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' },
  'qualifications/qualification-1': { opportunityId: 'opportunity-1', eligible: true, result: { code: 'QUALIFIED' }, qualificationPolicyVersion: 1, evaluatedAt: '2026-11-01T00:00:00.000Z' },
  'scorecards/scorecard-1': { opportunityId: 'opportunity-1', totalScore: 92, grade: 'A', recommendation: 'Pursue after hard gates and user review.', dimensions: [], calculatedAt: '2026-11-01T00:00:00.000Z' },
  'pursuits/pursuit-1': { opportunityId: 'opportunity-1', currentStage: 'QUALIFIED', estimatedValue: 50_000, nextAction: 'Schedule discovery', nextActionDueAt: '2026-11-04T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' },
  'stageTransitions/transition-1': { pursuitId: 'pursuit-1', toStage: 'QUALIFIED', transitionedAt: '2026-11-01T00:00:00.000Z' },
  'tasks/task-1': { pursuitId: 'pursuit-1', title: 'Research buyer priorities', dueAt: '2026-11-03T00:00:00.000Z', completedAt: null, createdAt: '2026-11-02T00:00:00.000Z' },
  'activities/activity-1': { clientId: 'client-1', opportunityId: 'opportunity-1', pursuitId: 'pursuit-1', activityType: 'REFERRAL_INTAKE', details: { referralId: 'referral-1' }, occurredAt: '2026-11-01T00:00:00.000Z' },
}

function database() { return new FakeFirestore(records) as unknown as Firestore }

describe('Firestore read projections', () => {
  it('builds the opportunity queue without exposing staffing records', async () => {
    const opportunities = await listFirestoreOpportunities(database(), {})
    expect(opportunities).toEqual([expect.objectContaining({ id: 'opportunity-1', clientName: 'Acme Private', score: 92, qualificationCode: 'QUALIFIED' })])
  })

  it('indexes canonical evidence URLs only for visible queue opportunities', async () => {
    const recordsWithEvidence = {
      ...records,
      'evidence/evidence-queue-url': {
        sourceRecordId: 'source-1',
        opportunityId: 'opportunity-1',
        excerpt: 'Original listing evidence.',
        sourceUrl: 'https://Marketplace.Example/projects/42?utm_source=search&b=2&a=1#details',
        capturedAt: '2026-11-02T00:00:00.000Z',
      },
    }
    const urls = await listFirestoreSavedOpportunitySourceUrls(new FakeFirestore(recordsWithEvidence) as unknown as Firestore)
    expect(urls).toEqual(new Set(['https://marketplace.example/projects/42?a=1&b=2']))
  })

  it('builds detail, client, pipeline, and dashboard projections from linked documents', async () => {
    const [detail, clients, pursuits, profile, dashboard] = await Promise.all([
      getFirestoreOpportunityDetail(database(), 'opportunity-1'), listFirestoreClients(database(), {}), listFirestorePursuits(database(), {}), getFirestoreClientProfile(database(), 'client-1'), getFirestoreTodayDashboard(database()),
    ])
    expect(detail).toMatchObject({ source: { type: 'REFERRAL' }, referral: { referrer_name: 'Trusted Referrer', contact_email: 'casey@acme.example' }, pursuit: { id: 'pursuit-1', currentStage: 'QUALIFIED' } })
    expect(clients).toEqual([expect.objectContaining({ id: 'client-1', opportunityCount: 1 })])
    expect(pursuits).toEqual([expect.objectContaining({ id: 'pursuit-1', title: 'Workflow modernization' })])
    expect(profile.opportunities).toEqual([expect.objectContaining({ id: 'opportunity-1', score: 92 })])
    expect(dashboard).toMatchObject({ metrics: { activePursuits: 1, activeValue: 50_000 }, highValue: [expect.objectContaining({ opportunityId: 'opportunity-1', score: 92 })] })
  })
})
