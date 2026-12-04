import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'
import { qualify, type ContractType, type QualificationResult } from '../domain/qualification.js'
import { contractTypeRating, score, scoreWeights, type ScoreInput } from '../domain/scoring.js'
import { OpportunityNotFoundError } from './detail-and-pipeline.js'

type Ratings = ScoreInput['ratings']
type Identity = Pick<VerifiedIdentity, 'subject' | 'email'>

export type OpportunityResearchInput = {
  evidenceExcerpt: string
  sourceUrl?: string | null
  estimatedValue?: number | null
  valueLowerBound?: number | null
  jurisdiction?: string | null
  capabilitySupported: boolean
  milestoneReady: boolean
  sourceSufficient: boolean
  ratings: Ratings
  nextAction?: string | null
}

export class OpportunityResearchError extends Error {}

function nextStatus(result: QualificationResult): 'NEW' | 'NURTURE' | 'RESEARCHING' {
  if (result.eligible) return 'NEW'
  return result.code === 'BELOW_MINIMUM_VALUE' ? 'NURTURE' : 'RESEARCHING'
}

function roundedContribution(rating: number, weight: number) {
  return Math.round((rating / 5) * weight * 100) / 100
}

/**
 * Appends evidence, qualification and score records. It never promotes an
 * opportunity to a pursuit: qualifying only makes it eligible for the
 * separate, owner-confirmed approval action.
 */
export async function requalifyOpportunity(pool: Pool, opportunityId: string, input: OpportunityResearchInput, identity: Identity) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const opportunityResult = await client.query<{
      client_id: string; contract_type: ContractType; status: string; has_pursuit: boolean; estimated_value: string | null; value_lower_bound: string | null; jurisdiction: string | null
    }>(`
      SELECT o.client_id, o.contract_type, o.status, o.estimated_value, o.value_lower_bound, o.jurisdiction,
        EXISTS(SELECT 1 FROM pursuit p WHERE p.opportunity_id = o.id) AS has_pursuit
      FROM opportunity o
      WHERE o.id = $1 AND o.deleted_at IS NULL
      FOR UPDATE
    `, [opportunityId])
    const opportunity = opportunityResult.rows[0]
    if (!opportunity || ['STAFFING', 'GOVERNMENT'].includes(opportunity.contract_type)) throw new OpportunityNotFoundError('Opportunity was not found.')
    if (opportunity.has_pursuit || !['NEW', 'RESEARCHING', 'NURTURE'].includes(opportunity.status)) {
      throw new OpportunityResearchError('Only an unapproved discovery can be requalified through research.')
    }
    const policyResult = await client.query<{ version: number; minimum_contract_value: string }>(`
      SELECT version, minimum_contract_value FROM qualification_policy WHERE state = 'ACTIVE' LIMIT 1 FOR SHARE
    `)
    const policy = policyResult.rows[0]
    if (!policy) throw new OpportunityResearchError('No active qualification policy is configured.')

    const values = {
      estimatedValue: input.estimatedValue ?? null,
      valueLowerBound: input.valueLowerBound ?? null,
      jurisdiction: input.jurisdiction?.trim() || null,
    }
    const qualification = qualify({
      contractType: opportunity.contract_type,
      valueLowerBound: values.valueLowerBound,
      capabilitySupported: input.capabilitySupported,
      milestoneReady: input.milestoneReady,
      duplicateActivePursuit: false,
      sourceSufficient: input.sourceSufficient,
      minimumContractValue: Number(policy.minimum_contract_value),
    })
    const scored = score({ contractType: opportunity.contract_type, ratings: input.ratings })
    const source = await client.query<{ id: string }>(`
      INSERT INTO source_record (source_type, provider_key, external_id, raw_payload)
      VALUES ('MANUAL', 'opportunity_research', $1, $2)
      RETURNING id
    `, [randomUUID(), JSON.stringify({ intake: 'opportunity_research', capturedAt: new Date().toISOString() })])
    const evidence = await client.query<{ id: string }>(`
      INSERT INTO evidence (source_record_id, opportunity_id, excerpt, source_url)
      VALUES ($1, $2, $3, $4)
      RETURNING id
    `, [source.rows[0].id, opportunityId, input.evidenceExcerpt.trim(), input.sourceUrl?.trim() || null])
    const qualificationRecord = await client.query<{ id: string }>(`
      INSERT INTO qualification_result (opportunity_id, rules_version, qualification_policy_version, minimum_contract_value, eligible, result)
      VALUES ($1, 1, $2, $3, $4, $5)
      RETURNING id
    `, [opportunityId, policy.version, Number(policy.minimum_contract_value), qualification.eligible, JSON.stringify(qualification)])
    const scorecard = await client.query<{ id: string }>(`
      INSERT INTO scorecard (opportunity_id, rules_version, total_score, grade, recommendation)
      VALUES ($1, 1, $2, $3, $4)
      RETURNING id
    `, [opportunityId, scored.total, scored.grade, scored.recommendation])
    for (const [dimension, weight] of Object.entries(scoreWeights)) {
      const rating = dimension === 'contractType' ? contractTypeRating(opportunity.contract_type) : input.ratings[dimension as keyof Ratings]
      await client.query(`
        INSERT INTO score_dimension_result (scorecard_id, dimension, weight, rating, contribution, explanation)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [scorecard.rows[0].id, dimension, weight, rating, roundedContribution(rating, weight), dimension === 'contractType' ? 'Rating derived from the required source-priority rule.' : `${dimension} rating supplied during evidence-backed research.`])
    }
    const facts = { ...values, capabilitySupported: input.capabilitySupported, milestoneReady: input.milestoneReady, sourceSufficient: input.sourceSufficient, ratings: input.ratings, nextAction: input.nextAction?.trim() || null }
    await client.query(`
      INSERT INTO opportunity_research_revision (opportunity_id, evidence_id, qualification_result_id, scorecard_id, facts, created_by)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [opportunityId, evidence.rows[0].id, qualificationRecord.rows[0].id, scorecard.rows[0].id, JSON.stringify(facts), ownerId])
    const status = nextStatus(qualification)
    await client.query(`
      UPDATE opportunity
      SET estimated_value = $1, value_lower_bound = $2, jurisdiction = $3, status = $4::opportunity_status,
          updated_at = now()
      WHERE id = $5
    `, [values.estimatedValue, values.valueLowerBound, values.jurisdiction, status, opportunityId])
    await client.query(`
      INSERT INTO activity (client_id, opportunity_id, activity_type, details)
      VALUES ($1, $2, 'OPPORTUNITY_REQUALIFIED', $3)
    `, [opportunity.client_id, opportunityId, JSON.stringify({ evidenceId: evidence.rows[0].id, qualificationId: qualificationRecord.rows[0].id, scorecardId: scorecard.rows[0].id, priorStatus: opportunity.status, nextStatus: status, qualificationCode: qualification.code })])
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state)
      VALUES ($1, 'opportunity.requalified', 'opportunity', $2, $3, $4)
    `, [ownerId, opportunityId, JSON.stringify({ status: opportunity.status, estimatedValue: opportunity.estimated_value, valueLowerBound: opportunity.value_lower_bound }), JSON.stringify({ status, ...facts, qualificationCode: qualification.code })])
    await client.query('COMMIT')
    return { opportunityId, status, qualification, score: scored }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
