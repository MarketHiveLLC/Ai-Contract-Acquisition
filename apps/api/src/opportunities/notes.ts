import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'

export class OpportunityNoteError extends Error {}

export async function addOpportunityNote(pool: Pool, opportunityId: string, note: string, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const ownerId = await ensureOwnerUser(db, identity)
    const opportunity = await db.query<{ id: string; client_id: string; pursuit_id: string | null }>(`
      SELECT o.id, o.client_id, p.id AS pursuit_id FROM opportunity o LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.id = $1 AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') FOR UPDATE OF o
    `, [opportunityId])
    if (!opportunity.rows[0]) throw new OpportunityNoteError('Opportunity was not found.')
    const row = opportunity.rows[0]
    const activity = await db.query<{ id: string; occurred_at: Date }>(`
      INSERT INTO activity (client_id, opportunity_id, pursuit_id, activity_type, details)
      VALUES ($1, $2, $3, 'INTERNAL_NOTE', $4) RETURNING id, occurred_at
    `, [row.client_id, row.id, row.pursuit_id, JSON.stringify({ note: note.trim() })])
    await db.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'opportunity.note_added', 'opportunity', $2, $3)`, [ownerId, row.id, JSON.stringify({ activityId: activity.rows[0].id })])
    await db.query('COMMIT')
    return { id: activity.rows[0].id, occurredAt: activity.rows[0].occurred_at.toISOString() }
  } catch (error) { await db.query('ROLLBACK'); throw error } finally { db.release() }
}
