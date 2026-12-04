import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'
import { qualify, type ContractType, type QualificationResult } from '../domain/qualification.js'
import { contractTypeRating, score, scoreWeights, type ScoreInput } from '../domain/scoring.js'
import { getActiveQualificationPolicy } from '../settings/qualification-policy.js'

type Ratings = ScoreInput['ratings']
export type DiscoveryIntakeInput = {
  source: { sourceType: 'MANUAL' | 'FILE_IMPORT' | 'CONNECTOR' | 'MARKETPLACE' | 'RFP' | 'EMAIL'; providerKey?: string | null; externalId?: string | null; sourceUrl?: string | null; evidenceExcerpt: string }
  client: { canonicalName: string; legalName?: string | null; website?: string | null; countryCode?: string | null; industry?: string | null }
  opportunity: { title: string; needSummary: string; contractType: ContractType; estimatedValue?: number | null; valueLowerBound?: number | null; jurisdiction?: string | null; capabilitySupported: boolean; milestoneReady: boolean; sourceSufficient: boolean; ratings: Ratings; nextAction?: string | null; nextActionDueAt?: string | null }
}
export class DiscoveryIntakeError extends Error {}
export class DuplicateDiscoveryError extends DiscoveryIntakeError { constructor(readonly opportunityId: string) { super('An active opportunity with this client and title already exists. Review the existing record instead of creating a duplicate.') } }
type NewRecord = { id: string }

function statusFor(result: QualificationResult): 'NEW' | 'NURTURE' | 'RESEARCHING' | 'DISQUALIFIED' {
  // Discovery is an evidence-backed review record. It becomes a pursuit only
  // through the explicit approval workflow, never as an ingestion side effect.
  if (result.eligible) return 'NEW'
  if (result.code === 'STAFFING_EXCLUDED') return 'DISQUALIFIED'
  if (result.code === 'BELOW_MINIMUM_VALUE') return 'NURTURE'
  return 'RESEARCHING'
}

export async function createDiscovery(pool: Pool, input: DiscoveryIntakeInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const policy = await getActiveQualificationPolicy(pool)
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const ownerId = await ensureOwnerUser(db, identity)
    const lock = `${input.client.canonicalName.trim().toLowerCase()}|${input.opportunity.title.trim().toLowerCase()}`
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lock])
    const knownClient = await db.query<NewRecord>('SELECT id FROM client WHERE lower(canonical_name) = lower($1) LIMIT 1 FOR UPDATE', [input.client.canonicalName.trim()])
    const clientRecord = knownClient.rows[0] ?? (await db.query<NewRecord>(`
      INSERT INTO client (canonical_name, legal_name, website, country_code, industry) VALUES ($1, $2, $3, $4, $5) RETURNING id
    `, [input.client.canonicalName.trim(), input.client.legalName?.trim() || null, input.client.website?.trim() || null, input.client.countryCode?.trim().toUpperCase() || null, input.client.industry?.trim() || null])).rows[0]
    const duplicate = await db.query<NewRecord>(`
      SELECT o.id FROM opportunity o LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.client_id = $1 AND lower(o.title) = lower($2)
        AND (p.id IS NULL OR p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED'))
      LIMIT 1 FOR UPDATE OF o
    `, [clientRecord.id, input.opportunity.title.trim()])
    if (duplicate.rows[0]) throw new DuplicateDiscoveryError(duplicate.rows[0].id)
    const providerKey = input.source.providerKey?.trim() || 'manual_discovery'
    const externalId = input.source.externalId?.trim() || randomUUID()
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${providerKey}|${externalId}`])
    const knownSource = await db.query<NewRecord>('SELECT id FROM source_record WHERE provider_key = $1 AND external_id = $2 LIMIT 1', [providerKey, externalId])
    if (knownSource.rows[0]) throw new DiscoveryIntakeError('This source record was already imported. No duplicate opportunity was created.')
    const source = await db.query<NewRecord>(`
      INSERT INTO source_record (source_type, provider_key, external_id, raw_payload) VALUES ($1::source_type, $2, $3, $4) RETURNING id
    `, [input.source.sourceType, providerKey, externalId, JSON.stringify({ intake: 'manual_discovery', capturedAt: new Date().toISOString() })])
    const evidence = await db.query<NewRecord>('INSERT INTO evidence (source_record_id, excerpt, source_url) VALUES ($1, $2, $3) RETURNING id', [source.rows[0].id, input.source.evidenceExcerpt.trim(), input.source.sourceUrl?.trim() || null])
    const qualification = qualify({ contractType: input.opportunity.contractType, valueLowerBound: input.opportunity.valueLowerBound, capabilitySupported: input.opportunity.capabilitySupported, milestoneReady: input.opportunity.milestoneReady, duplicateActivePursuit: false, sourceSufficient: input.opportunity.sourceSufficient, minimumContractValue: policy.minimumContractValue })
    const opportunity = await db.query<NewRecord>(`
      INSERT INTO opportunity (source_record_id, client_id, title, need_summary, contract_type, estimated_value, value_lower_bound, jurisdiction, status, source_confidence)
      VALUES ($1, $2, $3, $4, $5::contract_type, $6, $7, $8, $9::opportunity_status, 1) RETURNING id
    `, [source.rows[0].id, clientRecord.id, input.opportunity.title.trim(), input.opportunity.needSummary.trim(), input.opportunity.contractType, input.opportunity.estimatedValue ?? null, input.opportunity.valueLowerBound ?? null, input.opportunity.jurisdiction?.trim() || null, statusFor(qualification)])
    await db.query('INSERT INTO qualification_result (opportunity_id, rules_version, qualification_policy_version, minimum_contract_value, eligible, result) VALUES ($1, 1, $2, $3, $4, $5)', [opportunity.rows[0].id, policy.version, policy.minimumContractValue, qualification.eligible, JSON.stringify(qualification)])
    const scorecard = score({ contractType: input.opportunity.contractType, ratings: input.opportunity.ratings })
    const saved = await db.query<NewRecord>('INSERT INTO scorecard (opportunity_id, rules_version, total_score, grade, recommendation) VALUES ($1, 1, $2, $3, $4) RETURNING id', [opportunity.rows[0].id, scorecard.total, scorecard.grade, scorecard.recommendation])
    for (const [dimension, weight] of Object.entries(scoreWeights)) {
      const rating = dimension === 'contractType' ? contractTypeRating(input.opportunity.contractType) : input.opportunity.ratings[dimension as keyof Ratings]
      const contribution = Math.round((rating / 5) * weight * 100) / 100
      await db.query('INSERT INTO score_dimension_result (scorecard_id, dimension, weight, rating, contribution, explanation) VALUES ($1, $2, $3, $4, $5, $6)', [saved.rows[0].id, dimension, weight, rating, contribution, dimension === 'contractType' ? 'Rating derived from the required source-priority rule.' : `${dimension} rating supplied during discovery review.`])
    }
    await db.query("INSERT INTO activity (client_id, opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, NULL, 'DISCOVERY_INTAKE', $3)", [clientRecord.id, opportunity.rows[0].id, JSON.stringify({ sourceRecordId: source.rows[0].id, evidenceId: evidence.rows[0].id, qualificationCode: qualification.code, reviewState: statusFor(qualification) })])
    await db.query("INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'discovery.created', 'opportunity', $2, $3)", [ownerId, opportunity.rows[0].id, JSON.stringify({ sourceRecordId: source.rows[0].id, qualificationCode: qualification.code })])
    await db.query('COMMIT')
    return { sourceRecordId: source.rows[0].id, evidenceId: evidence.rows[0].id, clientId: clientRecord.id, opportunityId: opportunity.rows[0].id, pursuitId: null, qualification, score: scorecard, quarantined: input.opportunity.contractType === 'STAFFING' }
  } catch (error) { await db.query('ROLLBACK'); throw error } finally { db.release() }
}
