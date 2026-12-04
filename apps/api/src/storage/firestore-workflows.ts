import { createHash, randomUUID } from 'node:crypto'
import type { Firestore, Transaction } from 'firebase-admin/firestore'
import type { VerifiedIdentity } from '../auth/firebase.js'
import type { NewContactInput } from '../clients/contacts.js'
import { qualify, type ContractType } from '../domain/qualification.js'
import { validatePursuitTransition, type PursuitStage } from '../domain/pursuit.js'
import { contractTypeRating, score, scoreWeights, type ScoreInput } from '../domain/scoring.js'
import { getFirestoreActiveQualificationPolicy } from './firestore-policy.js'
import type { TaskInput } from '../tasks/tasks.js'

type Identity = Pick<VerifiedIdentity, 'subject' | 'email'>
type Data = Record<string, unknown>

export class FirestoreTaskWorkflowError extends Error {}
export class FirestoreContactWorkflowError extends Error {}
export class FirestoreOpportunityNoteError extends Error {}
export class FirestorePipelineTransitionError extends Error {}
export class FirestoreOpportunityNotFoundError extends Error {}
export class FirestoreOpportunityApprovalError extends Error {}
export class FirestoreOpportunityReviewError extends Error {}
export class FirestoreOpportunityResearchError extends Error {}
export class FirestoreOpportunityRemovalError extends Error {}

const now = () => new Date().toISOString()
const visible = (value: Data | undefined) => value && value.contractType !== 'STAFFING' && value.contractType !== 'GOVERNMENT' && typeof value.deletedAt !== 'string'
const contactPointKey = (channel: 'EMAIL' | 'PHONE', value: string) => createHash('sha256').update(`${channel}|${value}`).digest('hex')
type ResearchRatings = ScoreInput['ratings']
export type FirestoreOpportunityResearchInput = {
  evidenceExcerpt: string
  sourceUrl?: string | null
  estimatedValue?: number | null
  valueLowerBound?: number | null
  jurisdiction?: string | null
  capabilitySupported: boolean
  milestoneReady: boolean
  sourceSufficient: boolean
  ratings: ResearchRatings
  nextAction?: string | null
}

async function owner(transaction: Transaction, database: Firestore, identity: Identity, occurredAt: string) {
  const reference = database.doc(`appUsers/${identity.subject}`)
  const snapshot = await transaction.get(reference)
  if (!snapshot.exists) transaction.set(reference, { id: identity.subject, firebaseUid: identity.subject, email: identity.email.toLowerCase(), displayName: identity.email.split('@')[0] || 'Account owner', role: 'SUPERADMIN', createdAt: occurredAt, updatedAt: occurredAt })
}

function writeAudit(transaction: Transaction, database: Firestore, identity: Identity, eventType: string, entityType: string, entityId: string, afterState: Data, occurredAt: string) {
  const id = randomUUID()
  transaction.set(database.doc(`auditEvents/${id}`), { id, actorId: identity.subject, eventType, entityType, entityId, beforeState: null, afterState, occurredAt })
}

function writeActivity(transaction: Transaction, database: Firestore, input: { clientId?: string | null; opportunityId?: string | null; pursuitId?: string | null; activityType: string; details: Data; occurredAt: string }) {
  const id = randomUUID()
  transaction.set(database.doc(`activities/${id}`), { id, ...input })
  return id
}

export async function createFirestoreContact(database: Firestore, input: NewContactInput, identity: Identity) {
  if (!input.email?.trim() && !input.phone?.trim()) throw new FirestoreContactWorkflowError('Provide at least one contact method. It will remain pending verification and cannot authorize outreach.')
  const occurredAt = now(); const ids = { sourceId: randomUUID(), contactId: randomUUID(), activityId: randomUUID() }
  const email = input.email?.trim().toLowerCase()
  const phone = input.phone?.trim()
  const emailKeyId = email ? contactPointKey('EMAIL', email) : null
  const phoneKeyId = phone ? contactPointKey('PHONE', phone) : null
  return database.runTransaction(async (transaction) => {
    const clientRef = database.doc(`clients/${input.clientId}`)
    const [client, emailKey, phoneKey] = await Promise.all([
      transaction.get(clientRef), emailKeyId ? transaction.get(database.doc(`contactPointKeys/${emailKeyId}`)) : Promise.resolve(null), phoneKeyId ? transaction.get(database.doc(`contactPointKeys/${phoneKeyId}`)) : Promise.resolve(null),
    ])
    if (!client.exists) throw new FirestoreContactWorkflowError('Organization was not found.')
    if (emailKey?.exists || phoneKey?.exists) throw new FirestoreContactWorkflowError('That email address or phone number is already recorded. Review the existing contact before adding it again.')
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`sourceRecords/${ids.sourceId}`), { id: ids.sourceId, sourceType: 'MANUAL', providerKey: 'manual_contact', externalId: randomUUID(), rawPayload: { intake: 'manual_contact', provenanceNote: input.provenanceNote?.trim() || null, enteredAt: occurredAt }, receivedAt: occurredAt, createdAt: occurredAt })
    transaction.set(database.doc(`contacts/${ids.contactId}`), { id: ids.contactId, clientId: input.clientId, fullName: input.fullName.trim(), roleTitle: input.roleTitle?.trim() || null, countryCode: input.countryCode?.trim().toUpperCase() || null, email: email ?? null, phone: phone ?? null, verificationStatus: 'UNVERIFIED', sourceRecordId: ids.sourceId, createdAt: occurredAt, updatedAt: occurredAt })
    if (emailKeyId) transaction.set(database.doc(`contactPointKeys/${emailKeyId}`), { contactId: ids.contactId, channel: 'EMAIL', createdAt: occurredAt })
    if (phoneKeyId) transaction.set(database.doc(`contactPointKeys/${phoneKeyId}`), { contactId: ids.contactId, channel: 'PHONE', createdAt: occurredAt })
    transaction.set(database.doc(`activities/${ids.activityId}`), { id: ids.activityId, clientId: input.clientId, opportunityId: null, pursuitId: null, activityType: 'CONTACT_RECORDED', details: { contactId: ids.contactId, sourceRecordId: ids.sourceId }, occurredAt })
    writeAudit(transaction, database, identity, 'contact.created', 'contact', ids.contactId, { clientId: input.clientId, verificationStatus: 'UNVERIFIED' }, occurredAt)
    return { id: ids.contactId, fullName: input.fullName.trim(), verificationStatus: 'UNVERIFIED', sourceRecordId: ids.sourceId }
  })
}

export async function verifyFirestoreContact(database: Firestore, input: { clientId: string; contactId: string; provenanceNote: string }, identity: Identity) {
  const occurredAt = now(); const sourceId = randomUUID(); const activityId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const [clientSnapshot, contactSnapshot] = await Promise.all([
      transaction.get(database.doc(`clients/${input.clientId}`)), transaction.get(database.doc(`contacts/${input.contactId}`)),
    ])
    const contact = contactSnapshot.data() as Data | undefined
    if (!clientSnapshot.exists || !contactSnapshot.exists || String(contact?.clientId ?? '') !== input.clientId) {
      throw new FirestoreContactWorkflowError('The contact was not found for this organization.')
    }
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`sourceRecords/${sourceId}`), { id: sourceId, sourceType: 'MANUAL', providerKey: 'contact_verification', externalId: randomUUID(), rawPayload: { provenanceNote: input.provenanceNote.trim(), verifiedAt: occurredAt }, receivedAt: occurredAt, createdAt: occurredAt })
    transaction.set(database.doc(`contacts/${input.contactId}`), { verificationStatus: 'VERIFIED', verifiedAt: occurredAt, verifiedBy: identity.subject, verificationSourceRecordId: sourceId, updatedAt: occurredAt }, { merge: true })
    transaction.set(database.doc(`activities/${activityId}`), { id: activityId, clientId: input.clientId, opportunityId: null, pursuitId: null, activityType: 'CONTACT_VERIFIED', details: { contactId: input.contactId, sourceRecordId: sourceId }, occurredAt })
    writeAudit(transaction, database, identity, 'contact.verified', 'contact', input.contactId, { clientId: input.clientId, verificationStatus: 'VERIFIED', sourceRecordId: sourceId }, occurredAt)
    return { id: input.contactId, verificationStatus: 'VERIFIED' as const }
  })
}

export async function addFirestoreOpportunityNote(database: Firestore, opportunityId: string, note: string, identity: Identity) {
  const occurredAt = now(); const activityId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const opportunitySnapshot = await transaction.get(database.doc(`opportunities/${opportunityId}`)); const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNoteError('Opportunity was not found.')
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`activities/${activityId}`), { id: activityId, clientId: opportunity!.clientId, opportunityId, pursuitId: null, activityType: 'INTERNAL_NOTE', details: { note: note.trim() }, occurredAt })
    writeAudit(transaction, database, identity, 'opportunity.note_added', 'opportunity', opportunityId, { activityId }, occurredAt)
    return { id: activityId, occurredAt }
  })
}

/**
 * Records a new evidence-backed research revision. Qualification and score
 * records are append-only; eligibility still requires a separate owner
 * approval before a pursuit can be created.
 */
export async function requalifyFirestoreOpportunity(database: Firestore, opportunityId: string, input: FirestoreOpportunityResearchInput, identity: Identity) {
  const policy = await getFirestoreActiveQualificationPolicy(database)
  const occurredAt = now()
  const ids = {
    sourceRecordId: randomUUID(), evidenceId: randomUUID(), qualificationId: randomUUID(), scorecardId: randomUUID(), revisionId: randomUUID(), activityId: randomUUID(), auditId: randomUUID(),
  }
  return database.runTransaction(async (transaction) => {
    const opportunityRef = database.doc(`opportunities/${opportunityId}`)
    const [opportunitySnapshot, pursuitKeySnapshot] = await Promise.all([
      transaction.get(opportunityRef), transaction.get(database.doc(`pursuitKeys/${opportunityId}`)),
    ])
    const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNotFoundError('Opportunity was not found.')
    if (pursuitKeySnapshot.exists || !['NEW', 'RESEARCHING', 'NURTURE'].includes(String(opportunity!.status ?? ''))) {
      throw new FirestoreOpportunityResearchError('Only an unapproved discovery can be requalified through research.')
    }
    const contractType = String(opportunity!.contractType) as ContractType
    const qualification = qualify({
      contractType,
      valueLowerBound: input.valueLowerBound ?? null,
      capabilitySupported: input.capabilitySupported,
      milestoneReady: input.milestoneReady,
      duplicateActivePursuit: false,
      sourceSufficient: input.sourceSufficient,
      minimumContractValue: policy.minimumContractValue,
    })
    const scored = score({ contractType, ratings: input.ratings })
    const status = qualification.eligible ? 'NEW' : qualification.code === 'BELOW_MINIMUM_VALUE' ? 'NURTURE' : 'RESEARCHING'
    const dimensions = Object.entries(scoreWeights).map(([dimension, weight]) => {
      const rating = dimension === 'contractType' ? contractTypeRating(contractType) : input.ratings[dimension as keyof ResearchRatings]
      return { dimension, weight, rating, contribution: Math.round((rating / 5) * weight * 100) / 100, explanation: dimension === 'contractType' ? 'Rating derived from the required source-priority rule.' : `${dimension} rating supplied during evidence-backed research.` }
    })
    const facts = {
      estimatedValue: input.estimatedValue ?? null, valueLowerBound: input.valueLowerBound ?? null, jurisdiction: input.jurisdiction?.trim() || null,
      capabilitySupported: input.capabilitySupported, milestoneReady: input.milestoneReady, sourceSufficient: input.sourceSufficient, ratings: input.ratings, nextAction: input.nextAction?.trim() || null,
    }
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`sourceRecords/${ids.sourceRecordId}`), { id: ids.sourceRecordId, sourceType: 'MANUAL', providerKey: 'opportunity_research', externalId: ids.revisionId, rawPayload: { intake: 'opportunity_research', capturedAt: occurredAt }, receivedAt: occurredAt, createdAt: occurredAt })
    transaction.set(database.doc(`evidence/${ids.evidenceId}`), { id: ids.evidenceId, sourceRecordId: ids.sourceRecordId, opportunityId, excerpt: input.evidenceExcerpt.trim(), sourceUrl: input.sourceUrl?.trim() || null, capturedAt: occurredAt, createdAt: occurredAt })
    transaction.set(database.doc(`qualifications/${ids.qualificationId}`), { id: ids.qualificationId, opportunityId, rulesVersion: 1, qualificationPolicyVersion: policy.version, minimumContractValue: policy.minimumContractValue, eligible: qualification.eligible, result: qualification, evaluatedAt: occurredAt })
    transaction.set(database.doc(`scorecards/${ids.scorecardId}`), { id: ids.scorecardId, opportunityId, rulesVersion: 1, totalScore: scored.total, grade: scored.grade, recommendation: scored.recommendation, dimensions, calculatedAt: occurredAt })
    transaction.set(database.doc(`researchRevisions/${ids.revisionId}`), { id: ids.revisionId, opportunityId, evidenceId: ids.evidenceId, qualificationId: ids.qualificationId, scorecardId: ids.scorecardId, facts, createdBy: identity.subject, createdAt: occurredAt })
    transaction.set(opportunityRef, { estimatedValue: facts.estimatedValue, valueLowerBound: facts.valueLowerBound, jurisdiction: facts.jurisdiction, status, latestQualificationId: ids.qualificationId, recommendedNextAction: facts.nextAction, updatedAt: occurredAt }, { merge: true })
    transaction.set(database.doc(`activities/${ids.activityId}`), { id: ids.activityId, clientId: opportunity!.clientId, opportunityId, pursuitId: null, activityType: 'OPPORTUNITY_REQUALIFIED', details: { evidenceId: ids.evidenceId, qualificationId: ids.qualificationId, scorecardId: ids.scorecardId, priorStatus: opportunity!.status, nextStatus: status, qualificationCode: qualification.code }, occurredAt })
    transaction.set(database.doc(`auditEvents/${ids.auditId}`), { id: ids.auditId, actorId: identity.subject, eventType: 'opportunity.requalified', entityType: 'opportunity', entityId: opportunityId, beforeState: { status: opportunity!.status, estimatedValue: opportunity!.estimatedValue ?? null, valueLowerBound: opportunity!.valueLowerBound ?? null }, afterState: { status, ...facts, qualificationCode: qualification.code }, occurredAt })
    return { opportunityId, status, qualification, score: scored }
  })
}

/**
 * Creates the first active pursuit only after an owner has explicitly reviewed
 * a discovery. This is deliberately separate from ingestion: qualification is
 * a recommendation, not authorization to pursue or contact a prospect.
 */
export async function approveFirestoreOpportunity(
  database: Firestore,
  input: { opportunityId: string; nextAction: string; nextActionDueAt?: string | null },
  identity: Identity,
) {
  const occurredAt = now()
  const pursuitId = randomUUID()
  const transitionId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const opportunityRef = database.doc(`opportunities/${input.opportunityId}`)
    const opportunitySnapshot = await transaction.get(opportunityRef)
    const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNotFoundError('Opportunity was not found.')

    const status = String(opportunity!.status ?? '')
    if (!['NEW', 'RESEARCHING'].includes(status)) {
      throw new FirestoreOpportunityApprovalError('Only a new or researching opportunity can be approved for an active pursuit.')
    }
    const qualificationId = typeof opportunity!.latestQualificationId === 'string' ? opportunity!.latestQualificationId : null
    if (!qualificationId) throw new FirestoreOpportunityApprovalError('The latest qualification record is unavailable. Re-evaluate this opportunity before approving it.')

    const pursuitKeyRef = database.doc(`pursuitKeys/${input.opportunityId}`)
    const [qualificationSnapshot, pursuitKeySnapshot] = await Promise.all([
      transaction.get(database.doc(`qualifications/${qualificationId}`)),
      transaction.get(pursuitKeyRef),
    ])
    const qualification = qualificationSnapshot.data() as Data | undefined
    if (!qualificationSnapshot.exists || qualification?.eligible !== true) {
      throw new FirestoreOpportunityApprovalError('This opportunity has not passed the current qualification gate and cannot enter the pipeline.')
    }
    if (pursuitKeySnapshot.exists) throw new FirestoreOpportunityApprovalError('This opportunity already has an active pursuit.')

    await owner(transaction, database, identity, occurredAt)
    transaction.set(opportunityRef, { status: 'QUALIFIED', approvedAt: occurredAt, approvedBy: identity.subject, updatedAt: occurredAt }, { merge: true })
    transaction.set(database.doc(`pursuits/${pursuitId}`), {
      id: pursuitId,
      opportunityId: input.opportunityId,
      ownerId: identity.subject,
      currentStage: 'QUALIFIED',
      estimatedValue: typeof opportunity!.estimatedValue === 'number' ? opportunity!.estimatedValue : opportunity!.valueLowerBound,
      nextAction: input.nextAction.trim(),
      nextActionDueAt: input.nextActionDueAt ?? null,
      createdAt: occurredAt,
      updatedAt: occurredAt,
    })
    transaction.set(pursuitKeyRef, { pursuitId, createdAt: occurredAt })
    transaction.set(database.doc(`stageTransitions/${transitionId}`), { id: transitionId, pursuitId, fromStage: null, toStage: 'QUALIFIED', reason: 'Approved by owner after discovery review.', actorId: identity.subject, transitionedAt: occurredAt })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId: input.opportunityId, pursuitId, activityType: 'OPPORTUNITY_APPROVED', details: { qualificationId, priorReviewState: status }, occurredAt })
    writeAudit(transaction, database, identity, 'opportunity.approved_for_pursuit', 'opportunity', input.opportunityId, { pursuitId, priorReviewState: status, nextAction: input.nextAction.trim() }, occurredAt)
    return { opportunityId: input.opportunityId, pursuitId, currentStage: 'QUALIFIED' as const }
  })
}

export async function setFirestoreOpportunityReviewState(
  database: Firestore,
  input: { opportunityId: string; reviewState: 'RESEARCHING' | 'NURTURE' | 'REJECTED'; reason?: string | null },
  identity: Identity,
) {
  const occurredAt = now()
  return database.runTransaction(async (transaction) => {
    const opportunityRef = database.doc(`opportunities/${input.opportunityId}`)
    const [opportunitySnapshot, pursuitKeySnapshot] = await Promise.all([
      transaction.get(opportunityRef),
      transaction.get(database.doc(`pursuitKeys/${input.opportunityId}`)),
    ])
    const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNotFoundError('Opportunity was not found.')
    const priorReviewState = String(opportunity!.status ?? '')
    if (!['NEW', 'RESEARCHING', 'NURTURE'].includes(priorReviewState) || pursuitKeySnapshot.exists) {
      throw new FirestoreOpportunityReviewError('Only an unapproved opportunity can be changed through the discovery review workflow.')
    }
    if (input.reviewState === 'REJECTED' && !input.reason?.trim()) {
      throw new FirestoreOpportunityReviewError('Record a rejection reason before rejecting an opportunity.')
    }

    await owner(transaction, database, identity, occurredAt)
    transaction.set(opportunityRef, { status: input.reviewState, reviewStateReason: input.reason?.trim() || null, reviewedAt: occurredAt, reviewedBy: identity.subject, updatedAt: occurredAt }, { merge: true })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId: input.opportunityId, pursuitId: null, activityType: 'OPPORTUNITY_REVIEW_STATE_CHANGED', details: { fromState: priorReviewState, toState: input.reviewState, reason: input.reason?.trim() || null }, occurredAt })
    writeAudit(transaction, database, identity, 'opportunity.review_state_changed', 'opportunity', input.opportunityId, { fromState: priorReviewState, toState: input.reviewState, reason: input.reason?.trim() || null }, occurredAt)
    return { opportunityId: input.opportunityId, previousState: priorReviewState, reviewState: input.reviewState }
  })
}

/**
 * Removes an unpursued record from operational views without destroying the
 * evidence or audit trail that explains how it entered the queue.
 */
export async function removeFirestoreOpportunityFromQueue(
  database: Firestore,
  opportunityId: string,
  identity: Identity,
) {
  const occurredAt = now()
  return database.runTransaction(async (transaction) => {
    const opportunityRef = database.doc(`opportunities/${opportunityId}`)
    const [opportunitySnapshot, pursuitKeySnapshot] = await Promise.all([
      transaction.get(opportunityRef),
      transaction.get(database.doc(`pursuitKeys/${opportunityId}`)),
    ])
    const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNotFoundError('Opportunity was not found.')
    if (pursuitKeySnapshot.exists) {
      throw new FirestoreOpportunityRemovalError('An opportunity with a sales pipeline record cannot be deleted from the queue. Close or withdraw the pursuit instead so its commercial history remains intact.')
    }

    await owner(transaction, database, identity, occurredAt)
    transaction.set(opportunityRef, { deletedAt: occurredAt, deletedBy: identity.subject, deletionReason: 'Removed from opportunity queue by owner.', updatedAt: occurredAt }, { merge: true })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId, pursuitId: null, activityType: 'OPPORTUNITY_REMOVED_FROM_QUEUE', details: { priorStatus: opportunity!.status ?? null }, occurredAt })
    writeAudit(transaction, database, identity, 'opportunity.removed_from_queue', 'opportunity', opportunityId, { priorStatus: opportunity!.status ?? null, removedAt: occurredAt }, occurredAt)
    return { opportunityId, removedAt: occurredAt }
  })
}

export async function createFirestoreTask(database: Firestore, input: TaskInput, identity: Identity) {
  const occurredAt = now(); const taskId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const pursuitSnapshot = await transaction.get(database.doc(`pursuits/${input.pursuitId}`)); const pursuit = pursuitSnapshot.data() as Data | undefined
    const opportunitySnapshot = pursuit ? await transaction.get(database.doc(`opportunities/${String(pursuit.opportunityId)}`)) : null; const opportunity = opportunitySnapshot?.data() as Data | undefined
    if (!pursuitSnapshot.exists || !visible(opportunity)) throw new FirestoreTaskWorkflowError('The selected pursuit is unavailable for tasks.')
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`tasks/${taskId}`), { id: taskId, pursuitId: input.pursuitId, ownerId: identity.subject, title: input.title.trim(), dueAt: input.dueAt ?? null, completedAt: null, createdAt: occurredAt })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId: String(pursuit!.opportunityId), pursuitId: input.pursuitId, activityType: 'TASK_CREATED', details: { taskId, title: input.title.trim() }, occurredAt })
    writeAudit(transaction, database, identity, 'task.created', 'task', taskId, { pursuitId: input.pursuitId, dueAt: input.dueAt ?? null }, occurredAt)
    return { id: taskId, title: input.title.trim(), dueAt: input.dueAt ?? null, completedAt: null }
  })
}

export async function createFirestoreResearchTask(database: Firestore, input: { opportunityId: string; title: string; dueAt?: string | null }, identity: Identity) {
  const occurredAt = now(); const taskId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const [opportunitySnapshot, pursuitKeySnapshot] = await Promise.all([
      transaction.get(database.doc(`opportunities/${input.opportunityId}`)), transaction.get(database.doc(`pursuitKeys/${input.opportunityId}`)),
    ])
    const opportunity = opportunitySnapshot.data() as Data | undefined
    if (!opportunitySnapshot.exists || !visible(opportunity) || pursuitKeySnapshot.exists || !['NEW', 'RESEARCHING', 'NURTURE'].includes(String(opportunity?.status ?? ''))) {
      throw new FirestoreTaskWorkflowError('Research tasks can only be added to an unapproved opportunity under review.')
    }
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`tasks/${taskId}`), { id: taskId, opportunityId: input.opportunityId, ownerId: identity.subject, title: input.title.trim(), dueAt: input.dueAt ?? null, completedAt: null, createdAt: occurredAt })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId: input.opportunityId, pursuitId: null, activityType: 'RESEARCH_TASK_CREATED', details: { taskId, title: input.title.trim() }, occurredAt })
    writeAudit(transaction, database, identity, 'research_task.created', 'task', taskId, { opportunityId: input.opportunityId, dueAt: input.dueAt ?? null }, occurredAt)
    return { id: taskId, title: input.title.trim(), dueAt: input.dueAt ?? null, completedAt: null }
  })
}

export async function completeFirestoreTask(database: Firestore, taskId: string, identity: Identity) {
  const occurredAt = now()
  return database.runTransaction(async (transaction) => {
    const taskSnapshot = await transaction.get(database.doc(`tasks/${taskId}`)); const task = taskSnapshot.data() as Data | undefined
    const pursuitSnapshot = task?.pursuitId ? await transaction.get(database.doc(`pursuits/${String(task.pursuitId)}`)) : null; const pursuit = pursuitSnapshot?.data() as Data | undefined
    const opportunityId = String(task?.opportunityId ?? pursuit?.opportunityId ?? '')
    const opportunitySnapshot = opportunityId ? await transaction.get(database.doc(`opportunities/${opportunityId}`)) : null; const opportunity = opportunitySnapshot?.data() as Data | undefined
    if (!taskSnapshot.exists || !visible(opportunity)) throw new FirestoreTaskWorkflowError('The task was not found.')
    if (task!.completedAt) throw new FirestoreTaskWorkflowError('This task is already complete.')
    await owner(transaction, database, identity, occurredAt)
    transaction.set(database.doc(`tasks/${taskId}`), { completedAt: occurredAt }, { merge: true })
    const researchTask = !task!.pursuitId
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId, pursuitId: task!.pursuitId ? String(task!.pursuitId) : null, activityType: researchTask ? 'RESEARCH_TASK_COMPLETED' : 'TASK_COMPLETED', details: { taskId }, occurredAt })
    writeAudit(transaction, database, identity, researchTask ? 'research_task.completed' : 'task.completed', 'task', taskId, { completedAt: occurredAt }, occurredAt)
    return { id: taskId, completedAt: occurredAt }
  })
}

export async function transitionFirestorePursuit(database: Firestore, input: { pursuitId: string; nextStage: PursuitStage; nextAction: string; nextActionDueAt?: string | null; reason?: string | null }, identity: Identity) {
  const occurredAt = now()
  return database.runTransaction(async (transaction) => {
    const pursuitSnapshot = await transaction.get(database.doc(`pursuits/${input.pursuitId}`)); const pursuit = pursuitSnapshot.data() as Data | undefined
    const opportunitySnapshot = pursuit ? await transaction.get(database.doc(`opportunities/${String(pursuit.opportunityId)}`)) : null; const opportunity = opportunitySnapshot?.data() as Data | undefined
    const acceptedProposals = input.nextStage === 'SIGNED' ? await transaction.get(database.collection('proposals').where('pursuitId', '==', input.pursuitId).where('status', '==', 'ACCEPTED').limit(1)) : null
    const contract = input.nextStage === 'SIGNED' ? await transaction.get(database.doc(`contracts/${input.pursuitId}`)) : null
    if (!pursuitSnapshot.exists || !visible(opportunity)) throw new FirestoreOpportunityNotFoundError('Pursuit was not found.')
    try { validatePursuitTransition({ currentStage: pursuit!.currentStage as PursuitStage, nextStage: input.nextStage, nextAction: input.nextAction, signedEvidence: Boolean(contract?.exists || !acceptedProposals?.empty) }) }
    catch (error) { throw new FirestorePipelineTransitionError(error instanceof Error ? error.message : 'Invalid pipeline transition.') }
    await owner(transaction, database, identity, occurredAt)
    const previousStage = pursuit!.currentStage as PursuitStage
    transaction.set(database.doc(`pursuits/${input.pursuitId}`), { currentStage: input.nextStage, nextAction: input.nextAction.trim(), nextActionDueAt: input.nextActionDueAt ?? null, updatedAt: occurredAt }, { merge: true })
    const transitionId = randomUUID(); transaction.set(database.doc(`stageTransitions/${transitionId}`), { id: transitionId, pursuitId: input.pursuitId, fromStage: previousStage, toStage: input.nextStage, reason: input.reason?.trim() || null, actorId: identity.subject, transitionedAt: occurredAt })
    writeActivity(transaction, database, { clientId: String(opportunity!.clientId), opportunityId: String(pursuit!.opportunityId), pursuitId: input.pursuitId, activityType: 'PIPELINE_TRANSITION', details: { fromStage: previousStage, toStage: input.nextStage, reason: input.reason?.trim() || null }, occurredAt })
    writeAudit(transaction, database, identity, 'pursuit.stage_changed', 'pursuit', input.pursuitId, { stage: input.nextStage, nextAction: input.nextAction.trim() }, occurredAt)
    return { pursuitId: input.pursuitId, previousStage, currentStage: input.nextStage }
  })
}
