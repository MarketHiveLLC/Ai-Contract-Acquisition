import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'

export type NewContactInput = { clientId: string; fullName: string; roleTitle?: string | null; email?: string | null; phone?: string | null; countryCode?: string | null; provenanceNote?: string | null }
export class ContactWorkflowError extends Error {}
type RecordId = { id: string }

export async function createContact(pool: Pool, input: NewContactInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  if (!input.email?.trim() && !input.phone?.trim()) throw new ContactWorkflowError('Provide at least one contact method. It will remain pending verification and cannot authorize outreach.')
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const ownerId = await ensureOwnerUser(db, identity)
    const client = await db.query<RecordId>('SELECT id FROM client WHERE id = $1 FOR UPDATE', [input.clientId])
    if (!client.rows[0]) throw new ContactWorkflowError('Organization was not found.')
    const source = await db.query<RecordId>(`
      INSERT INTO source_record (source_type, provider_key, external_id, raw_payload)
      VALUES ('MANUAL', 'manual_contact', $1, $2) RETURNING id
    `, [randomUUID(), JSON.stringify({ intake: 'manual_contact', provenanceNote: input.provenanceNote?.trim() || null, enteredAt: new Date().toISOString() })])
    const contact = await db.query<RecordId>('INSERT INTO contact (client_id, full_name, role_title, country_code) VALUES ($1, $2, $3, $4) RETURNING id', [input.clientId, input.fullName.trim(), input.roleTitle?.trim() || null, input.countryCode?.trim().toUpperCase() || null])
    if (input.email?.trim()) await db.query("INSERT INTO contact_point (contact_id, channel, value, permission_status, source_record_id) VALUES ($1, 'EMAIL', $2, 'PENDING', $3)", [contact.rows[0].id, input.email.trim().toLowerCase(), source.rows[0].id])
    if (input.phone?.trim()) await db.query("INSERT INTO contact_point (contact_id, channel, value, permission_status, source_record_id) VALUES ($1, 'PHONE', $2, 'PENDING', $3)", [contact.rows[0].id, input.phone.trim(), source.rows[0].id])
    await db.query("INSERT INTO activity (client_id, activity_type, details) VALUES ($1, 'CONTACT_RECORDED', $2)", [input.clientId, JSON.stringify({ contactId: contact.rows[0].id, sourceRecordId: source.rows[0].id })])
    await db.query("INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'contact.created', 'contact', $2, $3)", [ownerId, contact.rows[0].id, JSON.stringify({ clientId: input.clientId, verificationStatus: 'UNVERIFIED' })])
    await db.query('COMMIT')
    return { id: contact.rows[0].id, fullName: input.fullName.trim(), verificationStatus: 'UNVERIFIED', sourceRecordId: source.rows[0].id }
  } catch (error) {
    await db.query('ROLLBACK')
    if (typeof error === 'object' && error && 'code' in error && error.code === '23505') throw new ContactWorkflowError('That email address or phone number is already recorded. Review the existing contact before adding it again.')
    throw error
  } finally { db.release() }
}

export async function verifyContact(pool: Pool, input: { clientId: string; contactId: string; provenanceNote: string }, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const ownerId = await ensureOwnerUser(db, identity)
    const contact = await db.query<RecordId>(`
      SELECT c.id FROM contact c
      JOIN client cl ON cl.id = c.client_id
      WHERE c.id = $1 AND c.client_id = $2
      FOR UPDATE
    `, [input.contactId, input.clientId])
    if (!contact.rows[0]) throw new ContactWorkflowError('The contact was not found for this organization.')
    const source = await db.query<RecordId>(`
      INSERT INTO source_record (source_type, provider_key, external_id, raw_payload)
      VALUES ('MANUAL', 'contact_verification', $1, $2)
      RETURNING id
    `, [randomUUID(), JSON.stringify({ provenanceNote: input.provenanceNote.trim(), verifiedAt: new Date().toISOString() })])
    await db.query(`UPDATE contact SET verification_status = 'VERIFIED', updated_at = now() WHERE id = $1`, [input.contactId])
    await db.query(`INSERT INTO activity (client_id, activity_type, details) VALUES ($1, 'CONTACT_VERIFIED', $2)`, [input.clientId, JSON.stringify({ contactId: input.contactId, sourceRecordId: source.rows[0].id })])
    await db.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'contact.verified', 'contact', $2, $3)`, [ownerId, input.contactId, JSON.stringify({ clientId: input.clientId, verificationStatus: 'VERIFIED', sourceRecordId: source.rows[0].id })])
    await db.query('COMMIT')
    return { id: input.contactId, verificationStatus: 'VERIFIED' as const }
  } catch (error) { await db.query('ROLLBACK'); throw error } finally { db.release() }
}
