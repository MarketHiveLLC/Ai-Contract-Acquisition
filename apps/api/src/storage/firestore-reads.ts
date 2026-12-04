import type { Firestore } from 'firebase-admin/firestore'
import { canonicalOpportunitySourceUrl } from '../discovery/saved-opportunity-index.js'
import { allowedNextStages, type PursuitStage } from '../domain/pursuit.js'
import { ClientNotFoundError } from '../clients/profile.js'
import { OpportunityNotFoundError } from '../opportunities/detail-and-pipeline.js'
import { activePursuitStages, type PipelinePursuit, type PursuitFilters } from '../opportunities/list-pursuits.js'
import { type OpportunityFilters, type OpportunitySummary, type OpportunityType } from '../opportunities/list-opportunities.js'

type RecordData = Record<string, unknown>
type Document = RecordData & { id: string }

const excludedContractTypes = new Set(['STAFFING', 'GOVERNMENT'])
const sourcePriority: Record<string, number> = { REFERRAL: 1, DIRECT_PRIVATE: 2, PRIVATE_RFP: 3, MARKETPLACE: 4, SUBCONTRACT: 5 }

function string(value: unknown): string | null { return typeof value === 'string' ? value : null }
function number(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? value : null }
function boolean(value: unknown): boolean | null { return typeof value === 'boolean' ? value : null }
function date(value: unknown): string { return string(value) ?? new Date(0).toISOString() }

async function collection(database: Firestore, name: string, limit = 500): Promise<Document[]> {
  const snapshot = await database.collection(name).limit(limit).get()
  return snapshot.docs.map((document) => ({ id: document.id, ...(document.data() as RecordData) }))
}

function latestByOpportunity<T extends Document>(records: T[], timestampField: string) {
  const latest = new Map<string, T>()
  for (const record of records) {
    const opportunityId = string(record.opportunityId)
    if (!opportunityId) continue
    const existing = latest.get(opportunityId)
    if (!existing || date(record[timestampField]) > date(existing[timestampField])) latest.set(opportunityId, record)
  }
  return latest
}

function isVisibleOpportunity(opportunity: Document) {
  return !excludedContractTypes.has(string(opportunity.contractType) ?? '') && string(opportunity.deletedAt) === null
}

function visibleClientName(opportunity: Document, clients: Map<string, Document>) {
  return string(clients.get(string(opportunity.clientId) ?? '')?.canonicalName) ?? 'Unknown client'
}

export async function listFirestoreOpportunities(database: Firestore, filters: OpportunityFilters): Promise<OpportunitySummary[]> {
  const [opportunities, clients, scorecards, qualifications] = await Promise.all([
    collection(database, 'opportunities'), collection(database, 'clients'), collection(database, 'scorecards'), collection(database, 'qualifications'),
  ])
  const clientById = new Map(clients.map((client) => [client.id, client]))
  const scoreByOpportunity = latestByOpportunity(scorecards, 'calculatedAt')
  const qualificationByOpportunity = latestByOpportunity(qualifications, 'evaluatedAt')
  const query = filters.query?.trim().toLocaleLowerCase()

  return opportunities
    .filter(isVisibleOpportunity)
    .filter((opportunity) => !filters.status || string(opportunity.status) === filters.status)
    .filter((opportunity) => !filters.contractType || string(opportunity.contractType) === filters.contractType)
    .filter((opportunity) => filters.minimumValue === undefined || Math.max(number(opportunity.valueLowerBound) ?? 0, number(opportunity.estimatedValue) ?? 0) >= filters.minimumValue)
    .filter((opportunity) => !query || `${string(opportunity.title) ?? ''} ${visibleClientName(opportunity, clientById)}`.toLocaleLowerCase().includes(query))
    .map((opportunity) => {
      const scorecard = scoreByOpportunity.get(opportunity.id)
      const qualification = qualificationByOpportunity.get(opportunity.id)
      return {
        id: opportunity.id, title: string(opportunity.title) ?? 'Untitled opportunity', clientName: visibleClientName(opportunity, clientById), contractType: string(opportunity.contractType) as OpportunityType,
        status: string(opportunity.status) as OpportunitySummary['status'], estimatedValue: number(opportunity.estimatedValue), valueLowerBound: number(opportunity.valueLowerBound), jurisdiction: string(opportunity.jurisdiction),
        score: number(scorecard?.totalScore), grade: string(scorecard?.grade), qualificationCode: string((qualification?.result as RecordData | undefined)?.code), createdAt: date(opportunity.createdAt),
      }
    })
    .sort((left, right) => (sourcePriority[left.contractType] ?? 99) - (sourcePriority[right.contractType] ?? 99) || (right.score ?? -1) - (left.score ?? -1) || right.createdAt.localeCompare(left.createdAt))
    .slice(0, 100)
}

/**
 * Source URLs of every saved record, including soft-deleted records. A removal
 * must not make the same external listing look newly discovered again.
 */
export async function listFirestoreSavedOpportunitySourceUrls(database: Firestore): Promise<Set<string>> {
  const [opportunities, evidence] = await Promise.all([collection(database, 'opportunities'), collection(database, 'evidence')])
  const savedOpportunities = opportunities.filter((opportunity) => !excludedContractTypes.has(string(opportunity.contractType) ?? ''))
  const savedOpportunityIds = new Set(savedOpportunities.map((opportunity) => opportunity.id))
  const savedSourceRecordIds = new Set(savedOpportunities.map((opportunity) => string(opportunity.sourceRecordId)).filter((id): id is string => Boolean(id)))
  return new Set(evidence.flatMap((item) => {
    if (!savedSourceRecordIds.has(string(item.sourceRecordId) ?? '') && !savedOpportunityIds.has(string(item.opportunityId) ?? '')) return []
    const canonical = canonicalOpportunitySourceUrl(string(item.sourceUrl))
    return canonical ? [canonical] : []
  }))
}

export async function getFirestoreOpportunityDetail(database: Firestore, opportunityId: string) {
  const opportunitySnapshot = await database.doc(`opportunities/${opportunityId}`).get()
  if (!opportunitySnapshot.exists) throw new OpportunityNotFoundError('Opportunity was not found.')
  const opportunity: Document = { id: opportunitySnapshot.id, ...(opportunitySnapshot.data() as RecordData) }
  if (!isVisibleOpportunity(opportunity)) throw new OpportunityNotFoundError('Opportunity was not found.')

  const [clientSnapshot, sourceSnapshot, qualifications, scorecards, pursuits, tasks, activities, evidence, referrals, contacts] = await Promise.all([
    database.doc(`clients/${string(opportunity.clientId)}`).get(), database.doc(`sourceRecords/${string(opportunity.sourceRecordId)}`).get(), collection(database, 'qualifications'), collection(database, 'scorecards'),
    collection(database, 'pursuits'), collection(database, 'tasks'), collection(database, 'activities'), collection(database, 'evidence'), collection(database, 'referrals'), collection(database, 'contacts'),
  ])
  const client: Document = clientSnapshot.exists ? { id: clientSnapshot.id, ...(clientSnapshot.data() as RecordData) } : { id: string(opportunity.clientId) ?? '', canonicalName: 'Unknown client' }
  const source: Document | null = sourceSnapshot.exists ? { id: sourceSnapshot.id, ...(sourceSnapshot.data() as RecordData) } : null
  const qualification = latestByOpportunity(qualifications, 'evaluatedAt').get(opportunityId)
  const scorecard = latestByOpportunity(scorecards, 'calculatedAt').get(opportunityId)
  const pursuit = pursuits.find((item) => string(item.opportunityId) === opportunityId) ?? null
  const contactId = referrals.filter((item) => string(item.clientId) === client.id).sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt)))[0]?.contactId
  const contact = contacts.find((item) => item.id === contactId) ?? null
  const opportunityEvidence = evidence
    .filter((item) => string(item.sourceRecordId) === source?.id || string(item.opportunityId) === opportunityId)
    .sort((left, right) => date(right.capturedAt).localeCompare(date(left.capturedAt)))
  const relatedTasks = tasks
    .filter((task) => string(task.opportunityId) === opportunityId || (pursuit && string(task.pursuitId) === pursuit.id))
    .sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt)))

  return {
    opportunity: { id: opportunity.id, title: string(opportunity.title) ?? 'Untitled opportunity', needSummary: string(opportunity.needSummary) ?? '', contractType: string(opportunity.contractType), status: string(opportunity.status), estimatedValue: number(opportunity.estimatedValue), valueLowerBound: number(opportunity.valueLowerBound), jurisdiction: string(opportunity.jurisdiction), recommendedNextAction: string(opportunity.recommendedNextAction), recommendedNextActionDueAt: string(opportunity.recommendedNextActionDueAt), createdAt: date(opportunity.createdAt) },
    client: { id: client.id, name: string(client.canonicalName) ?? 'Unknown client', website: string(client.website), countryCode: string(client.countryCode), industry: string(client.industry) },
    source: source ? { type: string(source.sourceType), providerKey: string(source.providerKey), externalId: string(source.externalId), receivedAt: date(source.receivedAt), evidence: opportunityEvidence.map((item) => ({ id: item.id, excerpt: string(item.excerpt) ?? '', sourceUrl: string(item.sourceUrl), capturedAt: date(item.capturedAt) })) } : null,
    referral: (() => { const referral = referrals.filter((item) => string(item.clientId) === client.id).sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt)))[0]; return referral ? { referrer_name: string(referral.referrerName) ?? '', referrer_organization: string(referral.referrerOrganization), relationship_strength: string(referral.relationshipStrength) ?? '', introduction_status: string(referral.introductionStatus) ?? '', relationship_notes: string(referral.relationshipNotes), contact_name: string(contact?.fullName), contact_role: string(contact?.roleTitle), contact_email: string(contact?.email) } : null })(),
    qualification: qualification ? { eligible: boolean(qualification.eligible) === true, result: qualification.result, qualification_policy_version: number(qualification.qualificationPolicyVersion) ?? 1, evaluatedAt: date(qualification.evaluatedAt) } : null,
    scorecard: scorecard ? { id: scorecard.id, totalScore: number(scorecard.totalScore), grade: string(scorecard.grade) ?? '', recommendation: string(scorecard.recommendation) ?? '', calculatedAt: date(scorecard.calculatedAt), dimensions: Array.isArray(scorecard.dimensions) ? scorecard.dimensions : [] } : null,
    pursuit: pursuit ? { id: pursuit.id, currentStage: string(pursuit.currentStage) as PursuitStage, nextAction: string(pursuit.nextAction) ?? '', nextActionDueAt: string(pursuit.nextActionDueAt), estimatedValue: number(pursuit.estimatedValue) ?? 0, updatedAt: date(pursuit.updatedAt), allowedNextStages: allowedNextStages(string(pursuit.currentStage) as PursuitStage) } : null,
    tasks: relatedTasks.map((task) => ({ id: task.id, title: string(task.title) ?? '', dueAt: string(task.dueAt), completedAt: string(task.completedAt), scope: task.pursuitId ? 'PURSUIT' : 'RESEARCH' })),
    activities: activities.filter((activity) => string(activity.opportunityId) === opportunityId).sort((left, right) => date(right.occurredAt).localeCompare(date(left.occurredAt))).slice(0, 50).map((activity) => ({ type: string(activity.activityType) ?? '', details: activity.details ?? {}, occurredAt: date(activity.occurredAt) })),
  }
}

export async function listFirestorePursuits(database: Firestore, filters: PursuitFilters): Promise<PipelinePursuit[]> {
  const [pursuits, opportunities, clients, transitions] = await Promise.all([collection(database, 'pursuits'), collection(database, 'opportunities'), collection(database, 'clients'), collection(database, 'stageTransitions')])
  const opportunityById = new Map(opportunities.map((item) => [item.id, item])); const clientById = new Map(clients.map((item) => [item.id, item]))
  const query = filters.query?.trim().toLocaleLowerCase()
  return pursuits.flatMap((pursuit) => {
    const opportunity = opportunityById.get(string(pursuit.opportunityId) ?? '')
    if (!opportunity || !isVisibleOpportunity(opportunity)) return []
    const client = clientById.get(string(opportunity.clientId) ?? '')
    const currentStage = string(pursuit.currentStage) as PursuitStage
    const haystack = `${string(opportunity.title) ?? ''} ${string(client?.canonicalName) ?? ''} ${string(pursuit.nextAction) ?? ''}`.toLocaleLowerCase()
    if ((filters.stage && currentStage !== filters.stage) || (query && !haystack.includes(query))) return []
    const stageEntered = transitions.filter((transition) => string(transition.pursuitId) === pursuit.id && string(transition.toStage) === currentStage).sort((left, right) => date(right.transitionedAt).localeCompare(date(left.transitionedAt)))[0]
    return [{ id: pursuit.id, opportunityId: opportunity.id, title: string(opportunity.title) ?? '', clientName: string(client?.canonicalName) ?? 'Unknown client', contractType: string(opportunity.contractType) ?? '', currentStage, estimatedValue: number(pursuit.estimatedValue) ?? 0, nextAction: string(pursuit.nextAction) ?? '', nextActionDueAt: string(pursuit.nextActionDueAt), stageEnteredAt: date(stageEntered?.transitionedAt ?? pursuit.createdAt), updatedAt: date(pursuit.updatedAt) }]
  }).sort((left, right) => (left.nextActionDueAt ?? '9999').localeCompare(right.nextActionDueAt ?? '9999') || right.updatedAt.localeCompare(left.updatedAt)).slice(0, 200)
}

export async function listFirestoreClients(database: Firestore, filters: { query?: string }) {
  const [clients, opportunities] = await Promise.all([collection(database, 'clients'), collection(database, 'opportunities')])
  const query = filters.query?.trim().toLocaleLowerCase()
  return clients.filter((client) => !query || `${string(client.canonicalName) ?? ''} ${string(client.industry) ?? ''}`.toLocaleLowerCase().includes(query)).map((client) => {
    const clientOpportunities = opportunities.filter((opportunity) => string(opportunity.clientId) === client.id && isVisibleOpportunity(opportunity))
    return { id: client.id, name: string(client.canonicalName) ?? '', industry: string(client.industry), countryCode: string(client.countryCode), verificationStatus: string(client.verificationStatus) ?? 'UNVERIFIED', opportunityCount: clientOpportunities.length, lastOpportunityAt: clientOpportunities.map((item) => date(item.updatedAt)).sort().at(-1) ?? null }
  }).sort((left, right) => (right.lastOpportunityAt ?? '').localeCompare(left.lastOpportunityAt ?? '') || left.name.localeCompare(right.name)).slice(0, 100)
}

export async function getFirestoreClientProfile(database: Firestore, clientId: string) {
  const clientSnapshot = await database.doc(`clients/${clientId}`).get()
  if (!clientSnapshot.exists) throw new ClientNotFoundError('Client was not found.')
  const client: Document = { id: clientSnapshot.id, ...(clientSnapshot.data() as RecordData) }
  const [contacts, opportunities, referrals, activities, pursuits, scorecards] = await Promise.all([collection(database, 'contacts'), collection(database, 'opportunities'), collection(database, 'referrals'), collection(database, 'activities'), collection(database, 'pursuits'), collection(database, 'scorecards')])
  const pursuitByOpportunity = new Map(pursuits.map((item) => [string(item.opportunityId), item])); const scoreByOpportunity = latestByOpportunity(scorecards, 'calculatedAt')
  return {
    client: { id: client.id, name: string(client.canonicalName) ?? '', legalName: string(client.legalName), website: string(client.website), countryCode: string(client.countryCode), industry: string(client.industry), verificationStatus: string(client.verificationStatus) ?? 'UNVERIFIED', createdAt: date(client.createdAt) },
    contacts: contacts.filter((contact) => string(contact.clientId) === clientId).sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt))).map((contact) => ({ id: contact.id, name: string(contact.fullName) ?? '', roleTitle: string(contact.roleTitle), countryCode: string(contact.countryCode), verificationStatus: string(contact.verificationStatus) ?? 'UNVERIFIED', email: string(contact.email), phone: string(contact.phone) })),
    opportunities: opportunities.filter((opportunity) => string(opportunity.clientId) === clientId && isVisibleOpportunity(opportunity)).sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt))).map((opportunity) => ({ id: opportunity.id, title: string(opportunity.title) ?? '', contractType: string(opportunity.contractType) ?? '', status: string(opportunity.status) ?? '', estimatedValue: number(opportunity.estimatedValue), currentStage: string(pursuitByOpportunity.get(opportunity.id)?.currentStage), score: number(scoreByOpportunity.get(opportunity.id)?.totalScore), createdAt: date(opportunity.createdAt) })),
    referrals: referrals.filter((referral) => string(referral.clientId) === clientId).sort((left, right) => date(right.createdAt).localeCompare(date(left.createdAt))).map((referral) => ({ referrerName: string(referral.referrerName) ?? '', referrerOrganization: string(referral.referrerOrganization), relationshipStrength: string(referral.relationshipStrength) ?? '', introductionStatus: string(referral.introductionStatus) ?? '', createdAt: date(referral.createdAt) })),
    activities: activities.filter((activity) => string(activity.clientId) === clientId).sort((left, right) => date(right.occurredAt).localeCompare(date(left.occurredAt))).slice(0, 20).map((activity) => ({ type: string(activity.activityType) ?? '', occurredAt: date(activity.occurredAt) })),
  }
}

export async function getFirestoreTodayDashboard(database: Firestore) {
  const [pursuits, opportunities, clients, tasks, scorecards] = await Promise.all([collection(database, 'pursuits'), collection(database, 'opportunities'), collection(database, 'clients'), collection(database, 'tasks'), collection(database, 'scorecards')])
  const opportunityById = new Map(opportunities.map((item) => [item.id, item])); const clientById = new Map(clients.map((item) => [item.id, item])); const scoreByOpportunity = latestByOpportunity(scorecards, 'calculatedAt'); const today = new Date().toISOString().slice(0, 10)
  const active = pursuits.filter((pursuit) => activePursuitStages.includes(string(pursuit.currentStage) as PursuitStage) && isVisibleOpportunity(opportunityById.get(string(pursuit.opportunityId) ?? '') ?? { id: '', contractType: 'STAFFING' }))
  const nextActions = active.map((pursuit) => { const opportunity = opportunityById.get(string(pursuit.opportunityId) ?? '')!; const client = clientById.get(string(opportunity.clientId) ?? ''); return { pursuitId: pursuit.id, opportunityId: opportunity.id, title: string(opportunity.title) ?? '', clientName: string(client?.canonicalName) ?? 'Unknown client', currentStage: string(pursuit.currentStage) ?? '', nextAction: string(pursuit.nextAction) ?? '', dueAt: string(pursuit.nextActionDueAt) } }).sort((left, right) => (left.dueAt ?? '9999').localeCompare(right.dueAt ?? '9999')).slice(0, 8)
  return {
    metrics: { activePursuits: active.length, activeValue: active.reduce((total, pursuit) => total + (number(pursuit.estimatedValue) ?? 0), 0), overdueActions: active.filter((pursuit) => (string(pursuit.nextActionDueAt) ?? '').slice(0, 10) < today).length, dueToday: active.filter((pursuit) => (string(pursuit.nextActionDueAt) ?? '').slice(0, 10) === today).length },
    nextActions,
    tasks: tasks.filter((task) => !task.completedAt).flatMap((task) => { const pursuit = pursuits.find((item) => item.id === string(task.pursuitId)); const opportunity = pursuit ? opportunityById.get(string(pursuit.opportunityId) ?? '') : null; return pursuit && opportunity && isVisibleOpportunity(opportunity) ? [{ id: task.id, pursuitId: pursuit.id, opportunityId: opportunity.id, title: string(opportunity.title) ?? '', taskTitle: string(task.title) ?? '', dueAt: string(task.dueAt) }] : [] }).sort((left, right) => (left.dueAt ?? '9999').localeCompare(right.dueAt ?? '9999')).slice(0, 8),
    highValue: opportunities.filter((opportunity) => isVisibleOpportunity(opportunity) && string(opportunity.status) === 'QUALIFIED').flatMap((opportunity) => { const scorecard = scoreByOpportunity.get(opportunity.id); const score = number(scorecard?.totalScore); if (score === null) return []; return [{ opportunityId: opportunity.id, title: string(opportunity.title) ?? '', clientName: visibleClientName(opportunity, clientById), score, estimatedValue: number(opportunity.estimatedValue), contractType: string(opportunity.contractType) ?? '' }] }).sort((left, right) => right.score - left.score || (right.estimatedValue ?? 0) - (left.estimatedValue ?? 0)).slice(0, 5),
  }
}
