import type { Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'
import { qualify, type ContractType, type QualificationResult } from '../domain/qualification.js'
import { contractTypeRating, score, scoreWeights, type ScoreInput } from '../domain/scoring.js'
import { getActiveQualificationPolicy } from '../settings/qualification-policy.js'

type Ratings = ScoreInput['ratings']

export type ReferralIntakeInput = {
  referrerName: string
  referrerOrganization?: string | null
  relationshipStrength: 'WEAK' | 'MODERATE' | 'STRONG' | 'TRUSTED'
  relationshipNotes?: string | null
  introductionStatus: 'INTRODUCTION_REQUESTED' | 'INTRODUCED' | 'DIRECT_CONTACT_AUTHORIZED' | 'NOT_REQUESTED'
  directContactAuthorizedBy?: string | null
  client: { canonicalName: string; legalName?: string | null; website?: string | null; countryCode?: string | null; industry?: string | null }
  contact?: { fullName: string; roleTitle?: string | null; email?: string | null; phone?: string | null; countryCode?: string | null } | null
  opportunity: {
    title: string
    needSummary: string
    estimatedValue?: number | null
    valueLowerBound?: number | null
    jurisdiction?: string | null
    capabilitySupported: boolean
    milestoneReady: boolean
    sourceSufficient: boolean
    ratings: Ratings
    nextAction?: string | null
    nextActionDueAt?: string | null
  }
}

export class ReferralIntakeError extends Error {}

type NewRecord = { id: string }

function opportunityStatus(result: QualificationResult): 'QUALIFIED' | 'NURTURE' | 'RESEARCHING' | 'DISQUALIFIED' {
  if (result.eligible) return 'QUALIFIED'
  if (result.code === 'STAFFING_EXCLUDED') return 'DISQUALIFIED'
  if (result.code === 'BELOW_MINIMUM_VALUE') return 'NURTURE'
  return 'RESEARCHING'
}

export async function createReferral(pool: Pool, input: ReferralIntakeInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const policy = await getActiveQualificationPolicy(pool)
  const qualification = qualify({
    contractType: 'REFERRAL' satisfies ContractType,
    valueLowerBound: input.opportunity.valueLowerBound,
    capabilitySupported: input.opportunity.capabilitySupported,
    milestoneReady: input.opportunity.milestoneReady,
    duplicateActivePursuit: false,
    sourceSufficient: input.opportunity.sourceSufficient,
    minimumContractValue: policy.minimumContractValue,
  })
  if (qualification.eligible && !input.opportunity.nextAction?.trim()) {
    throw new ReferralIntakeError('Qualified referrals require a next action before entering the pipeline.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const source = await client.query<NewRecord>(`
      INSERT INTO source_record (source_type, provider_key, external_id, raw_payload)
      VALUES ('REFERRAL', 'manual_referral', $1, $2)
      RETURNING id
    `, [randomUUID(), JSON.stringify({ intake: 'manual_referral', enteredAt: new Date().toISOString() })])

    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [input.client.canonicalName.trim().toLocaleLowerCase()])
    const knownClient = await client.query<NewRecord>(`
      SELECT id FROM client WHERE lower(canonical_name) = lower($1) LIMIT 1 FOR UPDATE
    `, [input.client.canonicalName.trim()])
    const clientRecord = knownClient.rows[0] ?? (await client.query<NewRecord>(`
      INSERT INTO client (canonical_name, legal_name, website, country_code, industry)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
    `, [
      input.client.canonicalName.trim(),
      input.client.legalName?.trim() || null,
      input.client.website?.trim() || null,
      input.client.countryCode?.trim().toUpperCase() || null,
      input.client.industry?.trim() || null,
    ])).rows[0]

    let contactId: string | null = null
    if (input.contact) {
      const contact = await client.query<NewRecord>(`
        INSERT INTO contact (client_id, full_name, role_title, country_code)
        VALUES ($1, $2, $3, $4)
        RETURNING id
      `, [clientRecord.id, input.contact.fullName.trim(), input.contact.roleTitle?.trim() || null, input.contact.countryCode?.trim().toUpperCase() || null])
      contactId = contact.rows[0].id
      if (input.contact.email?.trim()) {
        await client.query(`
          INSERT INTO contact_point (contact_id, channel, value, source_record_id)
          VALUES ($1, 'EMAIL', $2, $3)
        `, [contactId, input.contact.email.trim().toLowerCase(), source.rows[0].id])
      }
      if (input.contact.phone?.trim()) {
        await client.query(`
          INSERT INTO contact_point (contact_id, channel, value, source_record_id)
          VALUES ($1, 'PHONE', $2, $3)
        `, [contactId, input.contact.phone.trim(), source.rows[0].id])
      }
    }

    const referral = await client.query<NewRecord>(`
      INSERT INTO referral (
        source_record_id, referrer_name, referrer_organization, relationship_strength, client_id, contact_id,
        introduction_status, direct_contact_authorized_by, direct_contact_authorized_at, relationship_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
        CASE WHEN $8::text IS NULL THEN NULL ELSE now() END, $9)
      RETURNING id
    `, [
      source.rows[0].id, input.referrerName.trim(), input.referrerOrganization?.trim() || null, input.relationshipStrength,
      clientRecord.id, contactId, input.introductionStatus, input.directContactAuthorizedBy?.trim() || null, input.relationshipNotes?.trim() || null,
    ])

    const opportunity = await client.query<NewRecord>(`
      INSERT INTO opportunity (
        source_record_id, client_id, title, need_summary, contract_type, estimated_value, value_lower_bound,
        jurisdiction, status, source_confidence
      ) VALUES ($1, $2, $3, $4, 'REFERRAL', $5, $6, $7, $8, 1)
      RETURNING id
    `, [
      source.rows[0].id, clientRecord.id, input.opportunity.title.trim(), input.opportunity.needSummary.trim(),
      input.opportunity.estimatedValue ?? null, input.opportunity.valueLowerBound ?? null, input.opportunity.jurisdiction?.trim() || null,
      opportunityStatus(qualification),
    ])

    await client.query(`
      INSERT INTO qualification_result (
        opportunity_id, rules_version, qualification_policy_version, minimum_contract_value, eligible, result
      ) VALUES ($1, 1, $2, $3, $4, $5)
    `, [opportunity.rows[0].id, policy.version, policy.minimumContractValue, qualification.eligible, JSON.stringify(qualification)])

    const scorecard = score({ contractType: 'REFERRAL', ratings: input.opportunity.ratings })
    const savedScorecard = await client.query<NewRecord>(`
      INSERT INTO scorecard (opportunity_id, rules_version, total_score, grade, recommendation)
      VALUES ($1, 1, $2, $3, $4)
      RETURNING id
    `, [opportunity.rows[0].id, scorecard.total, scorecard.grade, scorecard.recommendation])
    for (const [dimension, weight] of Object.entries(scoreWeights)) {
      const rating = dimension === 'contractType' ? contractTypeRating('REFERRAL') : input.opportunity.ratings[dimension as keyof Ratings]
      const contribution = Math.round((rating / 5) * weight * 100) / 100
      await client.query(`
        INSERT INTO score_dimension_result (scorecard_id, dimension, weight, rating, contribution, explanation)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [savedScorecard.rows[0].id, dimension, weight, rating, contribution, `${dimension} rating supplied during referral review.`])
    }

    let pursuitId: string | null = null
    if (qualification.eligible) {
      const pursuit = await client.query<NewRecord>(`
        INSERT INTO pursuit (opportunity_id, owner_id, estimated_value, next_action, next_action_due_at)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
      `, [
        opportunity.rows[0].id, ownerId, input.opportunity.estimatedValue ?? input.opportunity.valueLowerBound,
        input.opportunity.nextAction?.trim(), input.opportunity.nextActionDueAt ?? null,
      ])
      pursuitId = pursuit.rows[0].id
      await client.query(`
        INSERT INTO stage_transition (pursuit_id, to_stage, reason, actor_id)
        VALUES ($1, 'QUALIFIED', 'Qualified from manual referral intake.', $2)
      `, [pursuitId, ownerId])
    }

    await client.query(`
      INSERT INTO activity (client_id, opportunity_id, pursuit_id, activity_type, details)
      VALUES ($1, $2, $3, 'REFERRAL_INTAKE', $4)
    `, [clientRecord.id, opportunity.rows[0].id, pursuitId, JSON.stringify({ referralId: referral.rows[0].id, qualificationCode: qualification.code })])
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state)
      VALUES ($1, 'referral.created', 'referral', $2, $3)
    `, [ownerId, referral.rows[0].id, JSON.stringify({ opportunityId: opportunity.rows[0].id, qualificationCode: qualification.code })])
    await client.query('COMMIT')

    return {
      referralId: referral.rows[0].id,
      clientId: clientRecord.id,
      contactId,
      opportunityId: opportunity.rows[0].id,
      pursuitId,
      qualification,
      score: scorecard,
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
