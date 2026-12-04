import { randomUUID } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import type { VerifiedIdentity } from '../auth/firebase.js'
import type { ProposalInput } from '../proposals/workspace.js'

type Identity = Pick<VerifiedIdentity, 'subject' | 'email'>
type Data = Record<string, unknown>
const now = () => new Date().toISOString()
const visible = (value: Data | undefined) => value && value.contractType !== 'STAFFING' && value.contractType !== 'GOVERNMENT'
const toMinor = (amount: number) => Math.round(amount * 100)

export class FirestoreProposalWorkspaceError extends Error {}

function audit(database: Firestore, transaction: Parameters<Firestore['runTransaction']>[0] extends (transaction: infer T) => unknown ? T : never, identity: Identity, eventType: string, proposalId: string, afterState: Data, occurredAt: string) {
  const id = randomUUID(); transaction.set(database.doc(`auditEvents/${id}`), { id, actorId: identity.subject, eventType, entityType: 'proposal', entityId: proposalId, beforeState: null, afterState, occurredAt })
}

function activity(database: Firestore, transaction: Parameters<Firestore['runTransaction']>[0] extends (transaction: infer T) => unknown ? T : never, input: Data) {
  const id = randomUUID(); transaction.set(database.doc(`activities/${id}`), { id, ...input }); return id
}

export async function createFirestoreProposal(database: Firestore, input: ProposalInput, identity: Identity) {
  const occurredAt = now(); const proposalId = randomUUID()
  return database.runTransaction(async (transaction) => {
    const [ownerSnapshot, pursuitSnapshot] = await Promise.all([transaction.get(database.doc(`appUsers/${identity.subject}`)), transaction.get(database.doc(`pursuits/${input.pursuitId}`))]); const pursuit = pursuitSnapshot.data() as Data | undefined
    const opportunitySnapshot = pursuit ? await transaction.get(database.doc(`opportunities/${String(pursuit.opportunityId)}`)) : null; const opportunity = opportunitySnapshot?.data() as Data | undefined
    const existing = pursuit ? await transaction.get(database.collection('proposals').where('pursuitId', '==', input.pursuitId)) : null
    if (!pursuitSnapshot.exists || !visible(opportunity)) throw new FirestoreProposalWorkspaceError('The selected pursuit is unavailable for proposals.')
    if (['SIGNED', 'LOST', 'WITHDRAWN', 'DISQUALIFIED'].includes(String(pursuit!.currentStage))) throw new FirestoreProposalWorkspaceError('A proposal cannot be drafted for a closed pursuit.')
    const version = Math.max(0, ...(existing?.docs.map((document) => Number(document.get('version')) || 0) ?? [])) + 1
    const milestones = input.milestones.map((milestone, index) => ({ position: index + 1, objective: milestone.objective.trim(), deliverables: milestone.deliverables, acceptanceCriteria: milestone.acceptanceCriteria, internalHours: milestone.internalHours, reserveAmountMinor: toMinor(milestone.reserveAmount), thirdPartyCostMinor: toMinor(milestone.thirdPartyCost), clientAmountMinor: toMinor(milestone.clientAmount), paymentTrigger: milestone.paymentTrigger.trim() }))
    if (!ownerSnapshot.exists) transaction.set(database.doc(`appUsers/${identity.subject}`), { id: identity.subject, firebaseUid: identity.subject, email: identity.email.toLowerCase(), displayName: identity.email.split('@')[0] || 'Account owner', role: 'SUPERADMIN', createdAt: occurredAt, updatedAt: occurredAt })
    transaction.set(database.doc(`proposals/${proposalId}`), { id: proposalId, pursuitId: input.pursuitId, version, status: 'DRAFT', clientLegalName: input.clientLegalName.trim(), currency: input.currency, validityDays: input.validityDays, milestones, createdAt: occurredAt, sentAt: null, acceptedAt: null })
    activity(database, transaction, { clientId: opportunity!.clientId, opportunityId: pursuit!.opportunityId, pursuitId: input.pursuitId, activityType: 'PROPOSAL_DRAFT_CREATED', details: { proposalId, version, milestoneCount: milestones.length }, occurredAt })
    audit(database, transaction, identity, 'proposal.draft_created', proposalId, { version, clientLegalName: input.clientLegalName.trim(), currency: input.currency }, occurredAt)
    return { id: proposalId, version, status: 'DRAFT' }
  })
}

export async function advanceFirestoreProposalLifecycle(database: Firestore, proposalId: string, action: 'SENT' | 'ACCEPTED' | 'CONTRACT_RECORDED', identity: Identity) {
  const occurredAt = now()
  return database.runTransaction(async (transaction) => {
    const [ownerSnapshot, proposalSnapshot] = await Promise.all([transaction.get(database.doc(`appUsers/${identity.subject}`)), transaction.get(database.doc(`proposals/${proposalId}`))]); const proposal = proposalSnapshot.data() as Data | undefined
    const pursuitSnapshot = proposal ? await transaction.get(database.doc(`pursuits/${String(proposal.pursuitId)}`)) : null; const pursuit = pursuitSnapshot?.data() as Data | undefined
    const opportunitySnapshot = pursuit ? await transaction.get(database.doc(`opportunities/${String(pursuit.opportunityId)}`)) : null; const opportunity = opportunitySnapshot?.data() as Data | undefined
    const contractSnapshot = action === 'CONTRACT_RECORDED' && pursuit ? await transaction.get(database.doc(`contracts/${String(proposal!.pursuitId)}`)) : null
    if (!proposalSnapshot.exists || !visible(opportunity)) throw new FirestoreProposalWorkspaceError('The proposal was not found.')
    const expected = action === 'SENT' ? 'DRAFT' : action === 'ACCEPTED' ? 'SENT' : 'ACCEPTED'
    if (proposal!.status !== expected) throw new FirestoreProposalWorkspaceError(`This action requires a ${expected.toLowerCase()} proposal.`)
    if (contractSnapshot?.exists) throw new FirestoreProposalWorkspaceError('A signed contract is already recorded for this pursuit.')
    if (!ownerSnapshot.exists) transaction.set(database.doc(`appUsers/${identity.subject}`), { id: identity.subject, firebaseUid: identity.subject, email: identity.email.toLowerCase(), displayName: identity.email.split('@')[0] || 'Account owner', role: 'SUPERADMIN', createdAt: occurredAt, updatedAt: occurredAt })
    if (action === 'SENT') transaction.set(database.doc(`proposals/${proposalId}`), { status: 'SENT', sentAt: occurredAt }, { merge: true })
    if (action === 'ACCEPTED') transaction.set(database.doc(`proposals/${proposalId}`), { status: 'ACCEPTED', acceptedAt: occurredAt }, { merge: true })
    if (action === 'CONTRACT_RECORDED') transaction.set(database.doc(`contracts/${String(proposal!.pursuitId)}`), { id: String(proposal!.pursuitId), pursuitId: proposal!.pursuitId, proposalId, acceptanceConfirmedAt: occurredAt, recordedBy: identity.subject, createdAt: occurredAt })
    const event = action === 'SENT' ? 'proposal.marked_sent' : action === 'ACCEPTED' ? 'proposal.acceptance_recorded' : 'contract.signed_recorded'; const activityType = action === 'SENT' ? 'PROPOSAL_MARKED_SENT' : action === 'ACCEPTED' ? 'PROPOSAL_ACCEPTED' : 'SIGNED_CONTRACT_RECORDED'
    activity(database, transaction, { clientId: opportunity!.clientId, opportunityId: pursuit!.opportunityId, pursuitId: proposal!.pursuitId, activityType, details: { proposalId }, occurredAt })
    audit(database, transaction, identity, event, proposalId, { action }, occurredAt)
    return { id: proposalId, status: action === 'SENT' ? 'SENT' : 'ACCEPTED', contractRecorded: action === 'CONTRACT_RECORDED' }
  })
}

export async function listFirestoreProposals(database: Firestore) {
  const [proposalSnapshot, pursuitSnapshot, opportunitySnapshot, clientSnapshot, contractSnapshot] = await Promise.all([database.collection('proposals').limit(200).get(), database.collection('pursuits').limit(500).get(), database.collection('opportunities').limit(500).get(), database.collection('clients').limit(500).get(), database.collection('contracts').limit(500).get()])
  const pursuits = new Map(pursuitSnapshot.docs.map((document) => [document.id, document.data() as Data])); const opportunities = new Map(opportunitySnapshot.docs.map((document) => [document.id, document.data() as Data])); const clients = new Map(clientSnapshot.docs.map((document) => [document.id, document.data() as Data]))
  const contracts = new Map(contractSnapshot.docs.map((document) => [String(document.get('pursuitId')), document.data() as Data]))
  return proposalSnapshot.docs.flatMap((document) => { const proposal = document.data() as Data; const pursuit = pursuits.get(String(proposal.pursuitId)); const opportunity = pursuit ? opportunities.get(String(pursuit.opportunityId)) : undefined; if (!pursuit || !visible(opportunity)) return []; const client = clients.get(String(opportunity!.clientId)); const milestones = Array.isArray(proposal.milestones) ? proposal.milestones as Data[] : []; return [{ id: document.id, version: Number(proposal.version), status: String(proposal.status), clientLegalName: String(proposal.clientLegalName), currency: String(proposal.currency), validityDays: Number(proposal.validityDays), createdAt: String(proposal.createdAt), sentAt: typeof proposal.sentAt === 'string' ? proposal.sentAt : null, acceptedAt: typeof proposal.acceptedAt === 'string' ? proposal.acceptedAt : null, pursuitId: String(proposal.pursuitId), opportunityId: String(pursuit.opportunityId), title: String(opportunity!.title), clientName: String(client?.canonicalName ?? 'Unknown client'), contractType: String(opportunity!.contractType), clientTotal: milestones.reduce((sum, milestone) => sum + (Number(milestone.clientAmountMinor) || 0), 0) / 100, milestoneCount: milestones.length, contractRecorded: contracts.has(String(proposal.pursuitId)) }]
  }).sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 100)
}
