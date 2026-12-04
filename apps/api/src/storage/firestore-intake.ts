import { createHash, randomUUID } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import type { VerifiedIdentity } from '../auth/firebase.js'
import { qualify, type ContractType, type QualificationResult } from '../domain/qualification.js'
import { contractTypeRating, score, scoreWeights, type ScoreInput } from '../domain/scoring.js'
import type { DiscoveryIntakeInput } from '../discovery/create-discovery.js'
import type { ReferralIntakeInput } from '../referrals/create-referral.js'
import { getFirestoreActiveQualificationPolicy } from './firestore-policy.js'

type Ratings = ScoreInput['ratings']
type Identity = Pick<VerifiedIdentity, 'subject' | 'email'>

export class FirestoreIntakeError extends Error {}
export class FirestoreDuplicateDiscoveryError extends FirestoreIntakeError {
  constructor(readonly opportunityId: string) { super('An active opportunity with this client and title already exists. Review the existing record instead of creating a duplicate.') }
}

function key(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase()
}

function timestamp() {
  return new Date().toISOString()
}

function discoveryStatusFor(result: QualificationResult): 'NEW' | 'NURTURE' | 'RESEARCHING' | 'DISQUALIFIED' {
  // An automated or manually captured discovery is never an active pursuit by
  // itself. Even a fully qualified result waits in NEW for explicit owner approval.
  if (result.eligible) return 'NEW'
  if (result.code === 'STAFFING_EXCLUDED') return 'DISQUALIFIED'
  if (result.code === 'BELOW_MINIMUM_VALUE') return 'NURTURE'
  return 'RESEARCHING'
}

function referralStatusFor(result: QualificationResult): 'QUALIFIED' | 'NURTURE' | 'RESEARCHING' | 'DISQUALIFIED' {
  if (result.eligible) return 'QUALIFIED'
  if (result.code === 'STAFFING_EXCLUDED') return 'DISQUALIFIED'
  if (result.code === 'BELOW_MINIMUM_VALUE') return 'NURTURE'
  return 'RESEARCHING'
}

function scoreDimensions(contractType: ContractType, ratings: Ratings, source: 'referral' | 'discovery') {
  return Object.entries(scoreWeights).map(([dimension, weight]) => {
    const rating = dimension === 'contractType' ? contractTypeRating(contractType) : ratings[dimension as keyof Ratings]
    return {
      dimension, weight, rating, contribution: Math.round((rating / 5) * weight * 100) / 100,
      explanation: dimension === 'contractType'
        ? 'Rating derived from the required source-priority rule.'
        : `${dimension} rating supplied during ${source} review.`,
    }
  })
}

function clientRecord(id: string, input: ReferralIntakeInput['client'], createdAt: string) {
  return {
    id, canonicalName: input.canonicalName.trim(), canonicalNameNormalized: normalize(input.canonicalName), legalName: input.legalName?.trim() || null,
    website: input.website?.trim() || null, countryCode: input.countryCode?.trim().toUpperCase() || null, industry: input.industry?.trim() || null,
    verificationStatus: 'UNVERIFIED', createdAt, updatedAt: createdAt,
  }
}

async function prepareOwnerAndClient(
  database: Firestore,
  transaction: Parameters<Firestore['runTransaction']>[0] extends (transaction: infer T) => unknown ? T : never,
  identity: Identity,
  client: ReferralIntakeInput['client'],
  createdAt: string,
) {
  const userRef = database.doc(`appUsers/${identity.subject}`)
  const clientKeyRef = database.doc(`clientKeys/${key(normalize(client.canonicalName))}`)
  const [userSnapshot, clientKeySnapshot] = await Promise.all([transaction.get(userRef), transaction.get(clientKeyRef)])
  const clientId = clientKeySnapshot.get('clientId') as string | undefined ?? randomUUID()
  return { userRef, userSnapshot, clientKeyRef, clientKeySnapshot, clientId, createdAt }
}

function writeOwnerAndClient(
  database: Firestore,
  transaction: Parameters<Firestore['runTransaction']>[0] extends (transaction: infer T) => unknown ? T : never,
  prepared: Awaited<ReturnType<typeof prepareOwnerAndClient>>,
  identity: Identity,
  client: ReferralIntakeInput['client'],
) {
  if (!prepared.userSnapshot.exists) {
    transaction.set(prepared.userRef, {
      id: identity.subject, firebaseUid: identity.subject, email: identity.email.toLowerCase(), displayName: identity.email.split('@')[0] || 'Account owner',
      role: 'SUPERADMIN', createdAt: prepared.createdAt, updatedAt: prepared.createdAt,
    })
  }
  if (!prepared.clientKeySnapshot.exists) {
    transaction.set(prepared.clientKeyRef, { clientId: prepared.clientId, canonicalNameNormalized: normalize(client.canonicalName), createdAt: prepared.createdAt })
    transaction.set(database.doc(`clients/${prepared.clientId}`), clientRecord(prepared.clientId, client, prepared.createdAt))
  }
}

export async function createFirestoreReferral(database: Firestore, input: ReferralIntakeInput, identity: Identity) {
  const policy = await getFirestoreActiveQualificationPolicy(database)
  const qualification = qualify({ contractType: 'REFERRAL', valueLowerBound: input.opportunity.valueLowerBound, capabilitySupported: input.opportunity.capabilitySupported, milestoneReady: input.opportunity.milestoneReady, duplicateActivePursuit: false, sourceSufficient: input.opportunity.sourceSufficient, minimumContractValue: policy.minimumContractValue })
  if (qualification.eligible && !input.opportunity.nextAction?.trim()) throw new FirestoreIntakeError('Qualified referrals require a next action before entering the pipeline.')

  const ids = { sourceRecordId: randomUUID(), evidenceId: randomUUID(), referralId: randomUUID(), opportunityId: randomUUID(), qualificationId: randomUUID(), scorecardId: randomUUID(), pursuitId: qualification.eligible ? randomUUID() : null, contactId: input.contact ? randomUUID() : null, stageTransitionId: qualification.eligible ? randomUUID() : null, activityId: randomUUID(), auditId: randomUUID() }
  const createdAt = timestamp()
  const scored = score({ contractType: 'REFERRAL', ratings: input.opportunity.ratings })

  return database.runTransaction(async (transaction) => {
    const prepared = await prepareOwnerAndClient(database, transaction, identity, input.client, createdAt)
    const sourceRef = database.doc(`sourceRecords/${ids.sourceRecordId}`)
    writeOwnerAndClient(database, transaction, prepared, identity, input.client)
    transaction.set(sourceRef, { id: ids.sourceRecordId, sourceType: 'REFERRAL', providerKey: 'manual_referral', externalId: randomUUID(), rawPayload: { intake: 'manual_referral', enteredAt: createdAt }, receivedAt: createdAt, createdAt })
    transaction.set(database.doc(`evidence/${ids.evidenceId}`), { id: ids.evidenceId, sourceRecordId: ids.sourceRecordId, excerpt: input.opportunity.needSummary.trim(), sourceUrl: null, capturedAt: createdAt, createdAt })
    if (input.contact && ids.contactId) {
      transaction.set(database.doc(`contacts/${ids.contactId}`), { id: ids.contactId, clientId: prepared.clientId, fullName: input.contact.fullName.trim(), roleTitle: input.contact.roleTitle?.trim() || null, countryCode: input.contact.countryCode?.trim().toUpperCase() || null, email: input.contact.email?.trim().toLowerCase() || null, phone: input.contact.phone?.trim() || null, verificationStatus: 'UNVERIFIED', createdAt, updatedAt: createdAt })
    }
    transaction.set(database.doc(`referrals/${ids.referralId}`), { id: ids.referralId, sourceRecordId: ids.sourceRecordId, referrerName: input.referrerName.trim(), referrerOrganization: input.referrerOrganization?.trim() || null, relationshipStrength: input.relationshipStrength, clientId: prepared.clientId, contactId: ids.contactId, introductionStatus: input.introductionStatus, directContactAuthorizedBy: input.directContactAuthorizedBy?.trim() || null, directContactAuthorizedAt: input.directContactAuthorizedBy?.trim() ? createdAt : null, relationshipNotes: input.relationshipNotes?.trim() || null, createdAt })
    transaction.set(database.doc(`opportunities/${ids.opportunityId}`), { id: ids.opportunityId, sourceRecordId: ids.sourceRecordId, clientId: prepared.clientId, title: input.opportunity.title.trim(), titleNormalized: normalize(input.opportunity.title), needSummary: input.opportunity.needSummary.trim(), contractType: 'REFERRAL', estimatedValue: input.opportunity.estimatedValue ?? null, valueLowerBound: input.opportunity.valueLowerBound ?? null, jurisdiction: input.opportunity.jurisdiction?.trim() || null, status: referralStatusFor(qualification), latestQualificationId: ids.qualificationId, sourceConfidence: 1, createdAt, updatedAt: createdAt })
    transaction.set(database.doc(`qualifications/${ids.qualificationId}`), { id: ids.qualificationId, opportunityId: ids.opportunityId, rulesVersion: 1, qualificationPolicyVersion: policy.version, minimumContractValue: policy.minimumContractValue, eligible: qualification.eligible, result: qualification, evaluatedAt: createdAt })
    transaction.set(database.doc(`scorecards/${ids.scorecardId}`), { id: ids.scorecardId, opportunityId: ids.opportunityId, rulesVersion: 1, totalScore: scored.total, grade: scored.grade, recommendation: scored.recommendation, dimensions: scoreDimensions('REFERRAL', input.opportunity.ratings, 'referral'), calculatedAt: createdAt })
    if (ids.pursuitId && ids.stageTransitionId) {
      transaction.set(database.doc(`pursuits/${ids.pursuitId}`), { id: ids.pursuitId, opportunityId: ids.opportunityId, ownerId: identity.subject, currentStage: 'QUALIFIED', estimatedValue: input.opportunity.estimatedValue ?? input.opportunity.valueLowerBound, nextAction: input.opportunity.nextAction?.trim(), nextActionDueAt: input.opportunity.nextActionDueAt ?? null, createdAt, updatedAt: createdAt })
      transaction.set(database.doc(`pursuitKeys/${ids.opportunityId}`), { pursuitId: ids.pursuitId, createdAt })
      transaction.set(database.doc(`stageTransitions/${ids.stageTransitionId}`), { id: ids.stageTransitionId, pursuitId: ids.pursuitId, fromStage: null, toStage: 'QUALIFIED', reason: 'Qualified from manual referral intake.', actorId: identity.subject, transitionedAt: createdAt })
    }
    transaction.set(database.doc(`activities/${ids.activityId}`), { id: ids.activityId, clientId: prepared.clientId, opportunityId: ids.opportunityId, pursuitId: ids.pursuitId, activityType: 'REFERRAL_INTAKE', details: { referralId: ids.referralId, qualificationCode: qualification.code }, occurredAt: createdAt })
    transaction.set(database.doc(`auditEvents/${ids.auditId}`), { id: ids.auditId, actorId: identity.subject, eventType: 'referral.created', entityType: 'referral', entityId: ids.referralId, beforeState: null, afterState: { opportunityId: ids.opportunityId, qualificationCode: qualification.code }, occurredAt: createdAt })
    return { referralId: ids.referralId, clientId: prepared.clientId, contactId: ids.contactId, opportunityId: ids.opportunityId, pursuitId: ids.pursuitId, qualification, score: scored }
  })
}

export async function createFirestoreDiscovery(database: Firestore, input: DiscoveryIntakeInput, identity: Identity) {
  const policy = await getFirestoreActiveQualificationPolicy(database)
  const qualification = qualify({ contractType: input.opportunity.contractType, valueLowerBound: input.opportunity.valueLowerBound, capabilitySupported: input.opportunity.capabilitySupported, milestoneReady: input.opportunity.milestoneReady, duplicateActivePursuit: false, sourceSufficient: input.opportunity.sourceSufficient, minimumContractValue: policy.minimumContractValue })

  const providerKey = input.source.providerKey?.trim() || 'manual_discovery'
  const externalId = input.source.externalId?.trim() || randomUUID()
  const ids = { sourceRecordId: randomUUID(), evidenceId: randomUUID(), opportunityId: randomUUID(), qualificationId: randomUUID(), scorecardId: randomUUID(), activityId: randomUUID(), auditId: randomUUID() }
  const createdAt = timestamp()
  const scored = score({ contractType: input.opportunity.contractType, ratings: input.opportunity.ratings })

  return database.runTransaction(async (transaction) => {
    const sourceKeyRef = database.doc(`sourceKeys/${key(`${providerKey}|${externalId}`)}`)
    const activeOpportunityKeyRef = database.doc(`activeOpportunityKeys/${key(`${normalize(input.client.canonicalName)}|${normalize(input.opportunity.title)}`)}`)
    const [prepared, sourceKeySnapshot, activeOpportunitySnapshot] = await Promise.all([
      prepareOwnerAndClient(database, transaction, identity, input.client, createdAt), transaction.get(sourceKeyRef), transaction.get(activeOpportunityKeyRef),
    ])
    if (sourceKeySnapshot.exists) throw new FirestoreIntakeError('This source record was already imported. No duplicate opportunity was created.')
    if (activeOpportunitySnapshot.exists) throw new FirestoreDuplicateDiscoveryError(String(activeOpportunitySnapshot.get('opportunityId')))

    writeOwnerAndClient(database, transaction, prepared, identity, input.client)
    transaction.set(sourceKeyRef, { sourceRecordId: ids.sourceRecordId, providerKey, externalId, createdAt })
    transaction.set(activeOpportunityKeyRef, { opportunityId: ids.opportunityId, clientId: prepared.clientId, titleNormalized: normalize(input.opportunity.title), createdAt })
    transaction.set(database.doc(`sourceRecords/${ids.sourceRecordId}`), { id: ids.sourceRecordId, sourceType: input.source.sourceType, providerKey, externalId, rawPayload: { intake: 'manual_discovery', capturedAt: createdAt }, receivedAt: createdAt, createdAt })
    transaction.set(database.doc(`evidence/${ids.evidenceId}`), { id: ids.evidenceId, sourceRecordId: ids.sourceRecordId, excerpt: input.source.evidenceExcerpt.trim(), sourceUrl: input.source.sourceUrl?.trim() || null, capturedAt: createdAt, createdAt })
    transaction.set(database.doc(`opportunities/${ids.opportunityId}`), { id: ids.opportunityId, sourceRecordId: ids.sourceRecordId, clientId: prepared.clientId, title: input.opportunity.title.trim(), titleNormalized: normalize(input.opportunity.title), needSummary: input.opportunity.needSummary.trim(), contractType: input.opportunity.contractType, estimatedValue: input.opportunity.estimatedValue ?? null, valueLowerBound: input.opportunity.valueLowerBound ?? null, jurisdiction: input.opportunity.jurisdiction?.trim() || null, status: discoveryStatusFor(qualification), latestQualificationId: ids.qualificationId, recommendedNextAction: input.opportunity.nextAction?.trim() || null, recommendedNextActionDueAt: input.opportunity.nextActionDueAt ?? null, sourceConfidence: 1, createdAt, updatedAt: createdAt })
    transaction.set(database.doc(`qualifications/${ids.qualificationId}`), { id: ids.qualificationId, opportunityId: ids.opportunityId, rulesVersion: 1, qualificationPolicyVersion: policy.version, minimumContractValue: policy.minimumContractValue, eligible: qualification.eligible, result: qualification, evaluatedAt: createdAt })
    transaction.set(database.doc(`scorecards/${ids.scorecardId}`), { id: ids.scorecardId, opportunityId: ids.opportunityId, rulesVersion: 1, totalScore: scored.total, grade: scored.grade, recommendation: scored.recommendation, dimensions: scoreDimensions(input.opportunity.contractType, input.opportunity.ratings, 'discovery'), calculatedAt: createdAt })
    transaction.set(database.doc(`activities/${ids.activityId}`), { id: ids.activityId, clientId: prepared.clientId, opportunityId: ids.opportunityId, pursuitId: null, activityType: 'DISCOVERY_INTAKE', details: { sourceRecordId: ids.sourceRecordId, evidenceId: ids.evidenceId, qualificationCode: qualification.code, reviewState: discoveryStatusFor(qualification) }, occurredAt: createdAt })
    transaction.set(database.doc(`auditEvents/${ids.auditId}`), { id: ids.auditId, actorId: identity.subject, eventType: 'discovery.created', entityType: 'opportunity', entityId: ids.opportunityId, beforeState: null, afterState: { sourceRecordId: ids.sourceRecordId, qualificationCode: qualification.code }, occurredAt: createdAt })
    return { sourceRecordId: ids.sourceRecordId, evidenceId: ids.evidenceId, clientId: prepared.clientId, opportunityId: ids.opportunityId, pursuitId: null, qualification, score: scored, quarantined: input.opportunity.contractType === 'STAFFING' }
  })
}
