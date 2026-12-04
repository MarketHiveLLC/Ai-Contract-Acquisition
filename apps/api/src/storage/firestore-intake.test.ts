import { describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase-admin/firestore'
import { createFirestoreDiscovery, createFirestoreReferral, FirestoreIntakeError } from './firestore-intake.js'

type StoredDocument = Record<string, unknown>

class FakeFirestore {
  readonly records = new Map<string, StoredDocument>()

  doc(path: string) {
    return { path }
  }

  async runTransaction<T>(callback: (transaction: { get: (reference: { path: string }) => Promise<{ exists: boolean; data: () => StoredDocument | undefined; get: (field: string) => unknown }>; set: (reference: { path: string }, value: StoredDocument, options?: { merge?: boolean }) => void }) => Promise<T>) {
    const transaction = {
      get: async (reference: { path: string }) => {
        const value = this.records.get(reference.path)
        return { exists: Boolean(value), data: () => value, get: (field: string) => value?.[field] }
      },
      set: (reference: { path: string }, value: StoredDocument, options?: { merge?: boolean }) => {
        this.records.set(reference.path, options?.merge ? { ...this.records.get(reference.path), ...value } : value)
      },
    }
    return callback(transaction)
  }
}

const identity = { subject: 'firebase-owner-id', email: 'andrew@hashalliance.app', emailVerified: true }
const ratings = { economics: 5, capabilityFit: 5, clientAccess: 4, scopeQuality: 4, timing: 4, riskConfidence: 4 }

function firestore() {
  return new FakeFirestore()
}

describe('Firestore intake repository', () => {
  it('persists referral attribution, evidence, qualification, pursuit, and audit records together', async () => {
    const database = firestore()
    const result = await createFirestoreReferral(database as unknown as Firestore, {
      referrerName: 'Trusted Referrer', relationshipStrength: 'TRUSTED', relationshipNotes: 'Met through a prior fixed-price delivery.', introductionStatus: 'DIRECT_CONTACT_AUTHORIZED', directContactAuthorizedBy: 'Trusted Referrer',
      client: { canonicalName: 'Acme Private Co', website: 'https://acme.example', countryCode: 'US', industry: 'Software' },
      contact: { fullName: 'Casey Buyer', roleTitle: 'VP Product', email: 'casey@acme.example', countryCode: 'US' },
      opportunity: { title: 'AI workflow modernization', needSummary: 'Replace manual review workflows with milestone-based automation.', estimatedValue: 45_000, valueLowerBound: 45_000, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings, nextAction: 'Schedule a discovery call' },
    }, identity)

    expect(result.qualification).toMatchObject({ eligible: true, code: 'QUALIFIED', minimumContractValue: 15_000 })
    expect(result.pursuitId).toBeTruthy()
    expect([...database.records.keys()]).toEqual(expect.arrayContaining([
      `referrals/${result.referralId}`, `opportunities/${result.opportunityId}`, `pursuits/${result.pursuitId}`,
    ]))
    expect(database.records.get(`referrals/${result.referralId}`)).toMatchObject({ referrerName: 'Trusted Referrer', introductionStatus: 'DIRECT_CONTACT_AUTHORIZED' })
    expect([...database.records.values()].some((record) => record.eventType === 'referral.created' && record.entityId === result.referralId)).toBe(true)
    expect([...database.records.values()].some((record) => 'internalHourlyRate' in record || 'internalHours' in record)).toBe(false)
  })

  it('quarantines staffing discovery outside the active pipeline', async () => {
    const database = firestore()
    const result = await createFirestoreDiscovery(database as unknown as Firestore, {
      source: { sourceType: 'MANUAL', evidenceExcerpt: 'Staff augmentation role for one engineer.' },
      client: { canonicalName: 'Staffing Example' },
      opportunity: { title: 'Contract engineer augmentation', needSummary: 'Full-time contractor request.', contractType: 'STAFFING', valueLowerBound: 80_000, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings },
    }, identity)

    expect(result).toMatchObject({ quarantined: true, pursuitId: null, qualification: { eligible: false, code: 'STAFFING_EXCLUDED' }, score: { total: null, grade: 'DISQUALIFIED' } })
    expect([...database.records.values()].some((record) => record.opportunityId === result.opportunityId && record.currentStage === 'QUALIFIED')).toBe(false)
  })

  it('keeps an eligible discovery in New until a person explicitly approves a pursuit', async () => {
    const database = firestore()
    const result = await createFirestoreDiscovery(database as unknown as Firestore, {
      source: { sourceType: 'RFP', evidenceExcerpt: 'Private RFP for a fixed-price AI workflow implementation.' },
      client: { canonicalName: 'Qualified Private Client' },
      opportunity: { title: 'AI workflow implementation', needSummary: 'Fixed-price milestones and accepted deliverables.', contractType: 'PRIVATE_RFP', valueLowerBound: 45_000, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings, nextAction: 'Review source evidence' },
    }, identity)

    expect(result).toMatchObject({ pursuitId: null, qualification: { eligible: true, code: 'QUALIFIED' } })
    expect(database.records.get(`opportunities/${result.opportunityId}`)).toMatchObject({ status: 'NEW', latestQualificationId: expect.any(String) })
    expect([...database.records.values()].some((record) => record.opportunityId === result.opportunityId && record.currentStage === 'QUALIFIED')).toBe(false)
  })

  it('preserves a missing discovery budget as unknown and routes it to research', async () => {
    const database = firestore()
    const result = await createFirestoreDiscovery(database as unknown as Firestore, {
      source: { sourceType: 'MARKETPLACE', evidenceExcerpt: 'Private software project scope; no budget was published.' },
      client: { canonicalName: 'Undisclosed private client' },
      opportunity: { title: 'Unpriced software modernization brief', needSummary: 'A published fixed-price project with the commercial value still unknown.', contractType: 'MARKETPLACE', valueLowerBound: null, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings },
    }, identity)

    expect(result).toMatchObject({ pursuitId: null, qualification: { eligible: false, code: 'VALUE_UNVERIFIED' } })
    expect(database.records.get(`opportunities/${result.opportunityId}`)).toMatchObject({ valueLowerBound: null, status: 'RESEARCHING' })
  })

  it('does not create a second record for the same provider and external source ID', async () => {
    const database = firestore()
    const input = {
      source: { sourceType: 'RFP' as const, providerKey: 'private-rfp-board', externalId: 'rfp-123', evidenceExcerpt: 'Private RFP for a fixed-price application.' },
      client: { canonicalName: 'RFP Client' },
      opportunity: { title: 'Fixed-price platform', needSummary: 'Milestone scope.', contractType: 'PRIVATE_RFP' as const, valueLowerBound: 35_000, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings, nextAction: 'Review requirements' },
    }
    await createFirestoreDiscovery(database as unknown as Firestore, input, identity)
    await expect(createFirestoreDiscovery(database as unknown as Firestore, input, identity)).rejects.toBeInstanceOf(FirestoreIntakeError)
  })
})
