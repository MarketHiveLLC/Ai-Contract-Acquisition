import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'
import { allowedNextStages, validatePursuitTransition, type PursuitStage } from '../domain/pursuit.js'
import { listTasksForOpportunity, listTasksForPursuit } from '../tasks/tasks.js'

export class OpportunityNotFoundError extends Error {}
export class PipelineTransitionError extends Error {}
export class OpportunityApprovalError extends Error {}
export class OpportunityReviewError extends Error {}
export class OpportunityRemovalError extends Error {}

export async function getOpportunityDetail(pool: Pool, opportunityId: string) {
  const opportunity = await pool.query<{
    id: string; title: string; need_summary: string; contract_type: string; status: string; estimated_value: string | null; value_lower_bound: string | null; jurisdiction: string | null; created_at: Date
    client_id: string; client_name: string; website: string | null; country_code: string | null; industry: string | null
  }>(`
    SELECT o.id, o.title, o.need_summary, o.contract_type, o.status, o.estimated_value, o.value_lower_bound, o.jurisdiction, o.created_at,
      c.id AS client_id, c.canonical_name AS client_name, c.website, c.country_code, c.industry
    FROM opportunity o JOIN client c ON c.id = o.client_id
    WHERE o.id = $1 AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND o.deleted_at IS NULL
  `, [opportunityId])
  const base = opportunity.rows[0]
  if (!base) throw new OpportunityNotFoundError('Opportunity was not found.')
  const [referral, qualification, scorecard, pursuit, activities, sourceEvidence] = await Promise.all([
    pool.query<{ referrer_name: string; referrer_organization: string | null; relationship_strength: string; introduction_status: string; relationship_notes: string | null; contact_name: string | null; contact_role: string | null; contact_email: string | null }>(`
      SELECT r.referrer_name, r.referrer_organization, r.relationship_strength, r.introduction_status, r.relationship_notes,
        ct.full_name AS contact_name, ct.role_title AS contact_role,
        (SELECT cp.value FROM contact_point cp WHERE cp.contact_id = ct.id AND cp.channel = 'EMAIL' LIMIT 1) AS contact_email
      FROM referral r LEFT JOIN contact ct ON ct.id = r.contact_id
      WHERE r.client_id = $1 ORDER BY r.created_at DESC LIMIT 1
    `, [base.client_id]),
    pool.query<{ eligible: boolean; result: { code?: string; minimumContractValue?: number }; qualification_policy_version: number; evaluated_at: Date }>(`SELECT eligible, result, qualification_policy_version, evaluated_at FROM qualification_result WHERE opportunity_id = $1 ORDER BY evaluated_at DESC LIMIT 1`, [opportunityId]),
    pool.query<{ id: string; total_score: string | null; grade: string; recommendation: string; calculated_at: Date }>(`SELECT id, total_score, grade, recommendation, calculated_at FROM scorecard WHERE opportunity_id = $1 ORDER BY calculated_at DESC LIMIT 1`, [opportunityId]),
    pool.query<{ id: string; current_stage: PursuitStage; next_action: string; next_action_due_at: Date | null; estimated_value: string; updated_at: Date }>(`SELECT id, current_stage, next_action, next_action_due_at, estimated_value, updated_at FROM pursuit WHERE opportunity_id = $1`, [opportunityId]),
    pool.query<{ activity_type: string; details: unknown; occurred_at: Date }>(`SELECT activity_type, details, occurred_at FROM activity WHERE opportunity_id = $1 ORDER BY occurred_at DESC LIMIT 50`, [opportunityId]),
    pool.query<{ source_type: string; provider_key: string | null; external_id: string | null; received_at: Date; evidence_id: string | null; excerpt: string | null; source_url: string | null; captured_at: Date | null }>(`
      SELECT sr.source_type, sr.provider_key, sr.external_id, sr.received_at, e.id AS evidence_id, e.excerpt, e.source_url, e.captured_at
      FROM opportunity o JOIN source_record sr ON sr.id = o.source_record_id
      LEFT JOIN evidence e ON e.source_record_id = sr.id OR e.opportunity_id = o.id
      WHERE o.id = $1 ORDER BY e.captured_at DESC NULLS LAST
    `, [opportunityId]),
  ])
  const dimensions = scorecard.rows[0] ? await pool.query<{ dimension: string; weight: string; rating: string; contribution: string; explanation: string }>(`
    SELECT dimension, weight, rating, contribution, explanation FROM score_dimension_result
    WHERE scorecard_id = $1 ORDER BY dimension
  `, [scorecard.rows[0].id]) : { rows: [] }
  const currentPursuit = pursuit.rows[0]
  const [researchTasks, pursuitTasks] = await Promise.all([
    listTasksForOpportunity(pool, opportunityId), currentPursuit ? listTasksForPursuit(pool, currentPursuit.id) : Promise.resolve([]),
  ])
  const tasks = [
    ...researchTasks.map((task) => ({ ...task, scope: 'RESEARCH' })),
    ...pursuitTasks.map((task) => ({ ...task, scope: 'PURSUIT' })),
  ]
  return {
    opportunity: { id: base.id, title: base.title, needSummary: base.need_summary, contractType: base.contract_type, status: base.status, estimatedValue: base.estimated_value ? Number(base.estimated_value) : null, valueLowerBound: base.value_lower_bound ? Number(base.value_lower_bound) : null, jurisdiction: base.jurisdiction, recommendedNextAction: null, recommendedNextActionDueAt: null, createdAt: base.created_at.toISOString() },
    client: { id: base.client_id, name: base.client_name, website: base.website, countryCode: base.country_code, industry: base.industry },
    source: sourceEvidence.rows[0] ? { type: sourceEvidence.rows[0].source_type, providerKey: sourceEvidence.rows[0].provider_key, externalId: sourceEvidence.rows[0].external_id, receivedAt: sourceEvidence.rows[0].received_at.toISOString(), evidence: sourceEvidence.rows.filter((row) => row.evidence_id).map((row) => ({ id: row.evidence_id!, excerpt: row.excerpt!, sourceUrl: row.source_url, capturedAt: row.captured_at!.toISOString() })) } : null,
    referral: referral.rows[0] ?? null,
    qualification: qualification.rows[0] ? { ...qualification.rows[0], evaluatedAt: qualification.rows[0].evaluated_at.toISOString() } : null,
    scorecard: scorecard.rows[0] ? { ...scorecard.rows[0], totalScore: scorecard.rows[0].total_score ? Number(scorecard.rows[0].total_score) : null, calculatedAt: scorecard.rows[0].calculated_at.toISOString(), dimensions: dimensions.rows.map((row) => ({ ...row, weight: Number(row.weight), rating: Number(row.rating), contribution: Number(row.contribution) })) } : null,
    pursuit: currentPursuit ? { id: currentPursuit.id, currentStage: currentPursuit.current_stage, nextAction: currentPursuit.next_action, nextActionDueAt: currentPursuit.next_action_due_at?.toISOString() ?? null, estimatedValue: Number(currentPursuit.estimated_value), updatedAt: currentPursuit.updated_at.toISOString(), allowedNextStages: allowedNextStages(currentPursuit.current_stage) } : null,
    tasks,
    activities: activities.rows.map((row) => ({ type: row.activity_type, details: row.details, occurredAt: row.occurred_at.toISOString() })),
  }
}

/** The PostgreSQL equivalent of the Firestore approval transaction. */
export async function approveOpportunity(
  pool: Pool,
  input: { opportunityId: string; nextAction: string; nextActionDueAt?: string | null },
  identity: Pick<VerifiedIdentity, 'subject' | 'email'>,
) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const opportunityResult = await client.query<{ id: string; client_id: string; status: string; contract_type: string; estimated_value: string | null; value_lower_bound: string | null }>(`
      SELECT id, client_id, status, contract_type, estimated_value, value_lower_bound
      FROM opportunity
      WHERE id = $1 AND deleted_at IS NULL
      FOR UPDATE
    `, [input.opportunityId])
    const opportunity = opportunityResult.rows[0]
    if (!opportunity || ['STAFFING', 'GOVERNMENT'].includes(opportunity.contract_type)) throw new OpportunityNotFoundError('Opportunity was not found.')
    if (!['NEW', 'RESEARCHING'].includes(opportunity.status)) {
      throw new OpportunityApprovalError('Only a new or researching opportunity can be approved for an active pursuit.')
    }
    const [qualificationResult, existingPursuit] = await Promise.all([
      client.query<{ eligible: boolean }>(`SELECT eligible FROM qualification_result WHERE opportunity_id = $1 ORDER BY evaluated_at DESC LIMIT 1`, [input.opportunityId]),
      client.query<{ id: string }>(`SELECT id FROM pursuit WHERE opportunity_id = $1 LIMIT 1 FOR UPDATE`, [input.opportunityId]),
    ])
    if (!qualificationResult.rows[0]?.eligible) {
      throw new OpportunityApprovalError('This opportunity has not passed the current qualification gate and cannot enter the pipeline.')
    }
    if (existingPursuit.rows[0]) throw new OpportunityApprovalError('This opportunity already has an active pursuit.')

    const pursuit = await client.query<{ id: string }>(`
      INSERT INTO pursuit (opportunity_id, owner_id, estimated_value, next_action, next_action_due_at)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
    `, [input.opportunityId, ownerId, opportunity.estimated_value ?? opportunity.value_lower_bound, input.nextAction.trim(), input.nextActionDueAt ?? null])
    const pursuitId = pursuit.rows[0].id
    await client.query(`UPDATE opportunity SET status = 'QUALIFIED', updated_at = now() WHERE id = $1`, [input.opportunityId])
    await client.query(`INSERT INTO stage_transition (pursuit_id, to_stage, reason, actor_id) VALUES ($1, 'QUALIFIED', 'Approved by owner after discovery review.', $2)`, [pursuitId, ownerId])
    await client.query(`INSERT INTO activity (client_id, opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, $3, 'OPPORTUNITY_APPROVED', $4)`, [opportunity.client_id, input.opportunityId, pursuitId, JSON.stringify({ priorReviewState: opportunity.status })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state) VALUES ($1, 'opportunity.approved_for_pursuit', 'opportunity', $2, $3, $4)`, [ownerId, input.opportunityId, JSON.stringify({ status: opportunity.status }), JSON.stringify({ pursuitId, status: 'QUALIFIED', nextAction: input.nextAction.trim() })])
    await client.query('COMMIT')
    return { opportunityId: input.opportunityId, pursuitId, currentStage: 'QUALIFIED' as const }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function setOpportunityReviewState(
  pool: Pool,
  input: { opportunityId: string; reviewState: 'RESEARCHING' | 'NURTURE' | 'REJECTED'; reason?: string | null },
  identity: Pick<VerifiedIdentity, 'subject' | 'email'>,
) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const result = await client.query<{ client_id: string; status: string; contract_type: string; pursuit_id: string | null }>(`
      SELECT o.client_id, o.status, o.contract_type, p.id AS pursuit_id
      FROM opportunity o
      LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.id = $1 AND o.deleted_at IS NULL
      FOR UPDATE OF o
    `, [input.opportunityId])
    const opportunity = result.rows[0]
    if (!opportunity || ['STAFFING', 'GOVERNMENT'].includes(opportunity.contract_type)) throw new OpportunityNotFoundError('Opportunity was not found.')
    if (!['NEW', 'RESEARCHING', 'NURTURE'].includes(opportunity.status) || opportunity.pursuit_id) {
      throw new OpportunityReviewError('Only an unapproved opportunity can be changed through the discovery review workflow.')
    }
    if (input.reviewState === 'REJECTED' && !input.reason?.trim()) {
      throw new OpportunityReviewError('Record a rejection reason before rejecting an opportunity.')
    }
    await client.query(`UPDATE opportunity SET status = $1::opportunity_status, updated_at = now() WHERE id = $2`, [input.reviewState, input.opportunityId])
    await client.query(`INSERT INTO activity (client_id, opportunity_id, activity_type, details) VALUES ($1, $2, 'OPPORTUNITY_REVIEW_STATE_CHANGED', $3)`, [opportunity.client_id, input.opportunityId, JSON.stringify({ fromState: opportunity.status, toState: input.reviewState, reason: input.reason?.trim() || null })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state) VALUES ($1, 'opportunity.review_state_changed', 'opportunity', $2, $3, $4)`, [ownerId, input.opportunityId, JSON.stringify({ status: opportunity.status }), JSON.stringify({ status: input.reviewState, reason: input.reason?.trim() || null })])
    await client.query('COMMIT')
    return { opportunityId: input.opportunityId, previousState: opportunity.status, reviewState: input.reviewState }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/**
 * Removes only unpursued records from operational views. The row and related
 * evidence are retained as an auditable tombstone rather than being erased.
 */
export async function removeOpportunityFromQueue(
  pool: Pool,
  opportunityId: string,
  identity: Pick<VerifiedIdentity, 'subject' | 'email'>,
) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const result = await client.query<{ client_id: string; status: string; contract_type: string; pursuit_id: string | null }>(`
      SELECT o.client_id, o.status, o.contract_type, p.id AS pursuit_id
      FROM opportunity o
      LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.id = $1 AND o.deleted_at IS NULL
      FOR UPDATE OF o
    `, [opportunityId])
    const opportunity = result.rows[0]
    if (!opportunity || ['STAFFING', 'GOVERNMENT'].includes(opportunity.contract_type)) throw new OpportunityNotFoundError('Opportunity was not found.')
    if (opportunity.pursuit_id) {
      throw new OpportunityRemovalError('An opportunity with a sales pipeline record cannot be deleted from the queue. Close or withdraw the pursuit instead so its commercial history remains intact.')
    }

    await client.query(`
      UPDATE opportunity
      SET deleted_at = now(), deleted_by = $1, deletion_reason = 'Removed from opportunity queue by owner.', updated_at = now()
      WHERE id = $2
    `, [ownerId, opportunityId])
    await client.query(`
      INSERT INTO activity (client_id, opportunity_id, activity_type, details)
      VALUES ($1, $2, 'OPPORTUNITY_REMOVED_FROM_QUEUE', $3)
    `, [opportunity.client_id, opportunityId, JSON.stringify({ priorStatus: opportunity.status })])
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state)
      VALUES ($1, 'opportunity.removed_from_queue', 'opportunity', $2, $3, $4)
    `, [ownerId, opportunityId, JSON.stringify({ status: opportunity.status }), JSON.stringify({ removed: true, reason: 'Removed from opportunity queue by owner.' })])
    await client.query('COMMIT')
    return { opportunityId, removedAt: new Date().toISOString() }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function transitionPursuit(pool: Pool, input: { pursuitId: string; nextStage: PursuitStage; nextAction: string; nextActionDueAt?: string | null; reason?: string | null }, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const current = await client.query<{ opportunity_id: string; current_stage: PursuitStage; next_action: string }>(`SELECT opportunity_id, current_stage, next_action FROM pursuit WHERE id = $1 FOR UPDATE`, [input.pursuitId])
    if (!current.rows[0]) throw new OpportunityNotFoundError('Pursuit was not found.')
    const pursuit = current.rows[0]
    const signedEvidence = input.nextStage === 'SIGNED' ? (await client.query<{ exists: boolean }>(`
      SELECT EXISTS(SELECT 1 FROM signed_contract WHERE pursuit_id = $1)
        OR EXISTS(SELECT 1 FROM proposal WHERE pursuit_id = $1 AND status = 'ACCEPTED') AS exists
    `, [input.pursuitId])).rows[0].exists : false
    try { validatePursuitTransition({ currentStage: pursuit.current_stage, nextStage: input.nextStage, nextAction: input.nextAction, signedEvidence }) }
    catch (error) { throw new PipelineTransitionError(error instanceof Error ? error.message : 'Invalid pipeline transition.') }
    await client.query(`UPDATE pursuit SET current_stage = $1, next_action = $2, next_action_due_at = $3, updated_at = now() WHERE id = $4`, [input.nextStage, input.nextAction.trim(), input.nextActionDueAt ?? null, input.pursuitId])
    await client.query(`INSERT INTO stage_transition (pursuit_id, from_stage, to_stage, reason, actor_id) VALUES ($1, $2, $3, $4, $5)`, [input.pursuitId, pursuit.current_stage, input.nextStage, input.reason?.trim() || null, ownerId])
    await client.query(`INSERT INTO activity (opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, 'PIPELINE_TRANSITION', $3)`, [pursuit.opportunity_id, input.pursuitId, JSON.stringify({ fromStage: pursuit.current_stage, toStage: input.nextStage, reason: input.reason?.trim() || null })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state) VALUES ($1, 'pursuit.stage_changed', 'pursuit', $2, $3, $4)`, [ownerId, input.pursuitId, JSON.stringify({ stage: pursuit.current_stage, nextAction: pursuit.next_action }), JSON.stringify({ stage: input.nextStage, nextAction: input.nextAction.trim() })])
    await client.query('COMMIT')
    return { pursuitId: input.pursuitId, previousStage: pursuit.current_stage, currentStage: input.nextStage }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}
