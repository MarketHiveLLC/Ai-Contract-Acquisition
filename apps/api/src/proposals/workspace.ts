import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'

export class ProposalWorkspaceError extends Error {}
export type ProposalMilestoneInput = { objective: string; deliverables: string[]; acceptanceCriteria: string[]; internalHours: number; reserveAmount: number; thirdPartyCost: number; clientAmount: number; paymentTrigger: string }
export type ProposalInput = { pursuitId: string; clientLegalName: string; currency: string; validityDays: number; milestones: ProposalMilestoneInput[] }

const toMinor = (amount: number) => Math.round(amount * 100)

export async function listProposals(pool: Pool) {
  const result = await pool.query<{
    id: string; version: number; status: string; client_legal_name: string; currency: string; validity_days: number; created_at: Date; sent_at: Date | null; accepted_at: Date | null
    pursuit_id: string; opportunity_id: string; title: string; client_name: string; contract_type: string; client_total_minor: string | null; milestone_count: string; contract_recorded: boolean
  }>(`
    SELECT pr.id, pr.version, pr.status, pr.client_legal_name, pr.currency, pr.validity_days, pr.created_at, pr.sent_at, pr.accepted_at,
      p.id AS pursuit_id, o.id AS opportunity_id, o.title, c.canonical_name AS client_name, o.contract_type,
      COALESCE(SUM(pm.client_amount_minor), 0) AS client_total_minor, COUNT(pm.id) AS milestone_count,
      EXISTS(SELECT 1 FROM signed_contract sc WHERE sc.proposal_id = pr.id) AS contract_recorded
    FROM proposal pr
    JOIN pursuit p ON p.id = pr.pursuit_id
    JOIN opportunity o ON o.id = p.opportunity_id
    JOIN client c ON c.id = o.client_id
    LEFT JOIN proposal_milestone pm ON pm.proposal_id = pr.id AND pm.cancelled_at IS NULL
    WHERE o.contract_type <> 'STAFFING'
    GROUP BY pr.id, p.id, o.id, c.id
    ORDER BY pr.created_at DESC
    LIMIT 100
  `)
  return result.rows.map((row) => ({
    id: row.id, version: row.version, status: row.status, clientLegalName: row.client_legal_name, currency: row.currency, validityDays: row.validity_days,
    createdAt: row.created_at.toISOString(), sentAt: row.sent_at?.toISOString() ?? null, acceptedAt: row.accepted_at?.toISOString() ?? null,
    pursuitId: row.pursuit_id, opportunityId: row.opportunity_id, title: row.title, clientName: row.client_name, contractType: row.contract_type,
    clientTotal: Number(row.client_total_minor) / 100, milestoneCount: Number(row.milestone_count), contractRecorded: row.contract_recorded,
  }))
}

export async function createProposal(pool: Pool, input: ProposalInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const pursuit = await client.query<{ id: string; opportunity_id: string; current_stage: string }>(`
      SELECT p.id, p.opportunity_id, p.current_stage FROM pursuit p
      JOIN opportunity o ON o.id = p.opportunity_id
      WHERE p.id = $1 AND o.contract_type <> 'STAFFING' FOR UPDATE
    `, [input.pursuitId])
    if (!pursuit.rows[0]) throw new ProposalWorkspaceError('The selected pursuit is unavailable for proposals.')
    if (['SIGNED', 'LOST', 'WITHDRAWN', 'DISQUALIFIED'].includes(pursuit.rows[0].current_stage)) throw new ProposalWorkspaceError('A proposal cannot be drafted for a closed pursuit.')
    const nextVersion = await client.query<{ version: number }>(`SELECT COALESCE(MAX(version), 0) + 1 AS version FROM proposal WHERE pursuit_id = $1`, [input.pursuitId])
    const proposal = await client.query<{ id: string; version: number }>(`
      INSERT INTO proposal (pursuit_id, version, client_legal_name, currency, validity_days)
      VALUES ($1, $2, $3, $4, $5) RETURNING id, version
    `, [input.pursuitId, nextVersion.rows[0].version, input.clientLegalName.trim(), input.currency, input.validityDays])
    for (const [index, milestone] of input.milestones.entries()) {
      await client.query(`
        INSERT INTO proposal_milestone (proposal_id, position, objective, deliverables, acceptance_criteria, internal_hours, reserve_amount_minor, third_party_cost_minor, client_amount_minor, payment_trigger)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [proposal.rows[0].id, index + 1, milestone.objective.trim(), JSON.stringify(milestone.deliverables), JSON.stringify(milestone.acceptanceCriteria), milestone.internalHours, toMinor(milestone.reserveAmount), toMinor(milestone.thirdPartyCost), toMinor(milestone.clientAmount), milestone.paymentTrigger.trim()])
    }
    await client.query(`INSERT INTO activity (opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, 'PROPOSAL_DRAFT_CREATED', $3)`, [pursuit.rows[0].opportunity_id, input.pursuitId, JSON.stringify({ proposalId: proposal.rows[0].id, version: proposal.rows[0].version, milestoneCount: input.milestones.length })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'proposal.draft_created', 'proposal', $2, $3)`, [ownerId, proposal.rows[0].id, JSON.stringify({ version: proposal.rows[0].version, clientLegalName: input.clientLegalName, currency: input.currency })])
    await client.query('COMMIT')
    return { id: proposal.rows[0].id, version: proposal.rows[0].version, status: 'DRAFT' }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}

export async function advanceProposalLifecycle(pool: Pool, proposalId: string, action: 'SENT' | 'ACCEPTED' | 'CONTRACT_RECORDED', identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const proposal = await client.query<{ id: string; pursuit_id: string; opportunity_id: string; status: string }>(`
      SELECT pr.id, pr.pursuit_id, p.opportunity_id, pr.status FROM proposal pr
      JOIN pursuit p ON p.id = pr.pursuit_id JOIN opportunity o ON o.id = p.opportunity_id
      WHERE pr.id = $1 AND o.contract_type <> 'STAFFING' FOR UPDATE
    `, [proposalId])
    const current = proposal.rows[0]
    if (!current) throw new ProposalWorkspaceError('The proposal was not found.')
    const expected = action === 'SENT' ? 'DRAFT' : action === 'ACCEPTED' ? 'SENT' : 'ACCEPTED'
    if (current.status !== expected) throw new ProposalWorkspaceError(`This action requires a ${expected.toLowerCase()} proposal.`)
    if (action === 'CONTRACT_RECORDED') {
      const alreadyRecorded = await client.query<{ exists: boolean }>('SELECT EXISTS(SELECT 1 FROM signed_contract WHERE pursuit_id = $1) AS exists', [current.pursuit_id])
      if (alreadyRecorded.rows[0].exists) throw new ProposalWorkspaceError('A signed contract is already recorded for this pursuit.')
    }
    if (action === 'SENT') await client.query(`UPDATE proposal SET status = 'SENT', sent_at = now() WHERE id = $1`, [proposalId])
    if (action === 'ACCEPTED') await client.query(`UPDATE proposal SET status = 'ACCEPTED', accepted_at = now() WHERE id = $1`, [proposalId])
    if (action === 'CONTRACT_RECORDED') await client.query(`INSERT INTO signed_contract (pursuit_id, proposal_id, acceptance_confirmed_at, recorded_by) VALUES ($1, $2, now(), $3)`, [current.pursuit_id, proposalId, ownerId])
    const event = action === 'SENT' ? 'proposal.marked_sent' : action === 'ACCEPTED' ? 'proposal.acceptance_recorded' : 'contract.signed_recorded'
    const activity = action === 'SENT' ? 'PROPOSAL_MARKED_SENT' : action === 'ACCEPTED' ? 'PROPOSAL_ACCEPTED' : 'SIGNED_CONTRACT_RECORDED'
    await client.query(`INSERT INTO activity (opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, $3, $4)`, [current.opportunity_id, current.pursuit_id, activity, JSON.stringify({ proposalId })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, $2, 'proposal', $3, $4)`, [ownerId, event, proposalId, JSON.stringify({ action })])
    await client.query('COMMIT')
    return { id: proposalId, status: action === 'SENT' ? 'SENT' : 'ACCEPTED', contractRecorded: action === 'CONTRACT_RECORDED' }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}
