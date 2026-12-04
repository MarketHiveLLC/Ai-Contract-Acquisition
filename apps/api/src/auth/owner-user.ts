import type { PoolClient } from 'pg'
import type { VerifiedIdentity } from './firebase.js'

export async function ensureOwnerUser(client: PoolClient, identity: Pick<VerifiedIdentity, 'subject' | 'email'>): Promise<string> {
  const existing = await client.query<{ id: string }>('SELECT id FROM app_user WHERE identity_subject = $1', [identity.subject])
  if (existing.rows[0]) {
    await promoteToSuperadmin(client, existing.rows[0].id)
    await activateProvisioning(client, identity)
    return existing.rows[0].id
  }

  const displayName = identity.email.split('@')[0] || 'Account owner'
  const created = await client.query<{ id: string }>(`
    INSERT INTO app_user (identity_provider, identity_subject, email, display_name, role)
    VALUES ('firebase', $1, $2, $3, 'SUPERADMIN')
    RETURNING id
  `, [identity.subject, identity.email.toLowerCase(), displayName])
  await promoteToSuperadmin(client, created.rows[0].id)
  await activateProvisioning(client, identity)
  return created.rows[0].id
}

async function promoteToSuperadmin(client: PoolClient, userId: string) {
  await client.query(`UPDATE app_user SET role = 'SUPERADMIN', updated_at = now() WHERE id = $1`, [userId])
  await client.query(`
    INSERT INTO app_user_role_assignment (user_id, role_id)
    SELECT $1, id FROM access_role WHERE code = 'SUPERADMIN'
    ON CONFLICT DO NOTHING
  `, [userId])
}

async function activateProvisioning(client: PoolClient, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  await client.query(`
    UPDATE account_provisioning
    SET state = 'ACTIVE', firebase_uid = $2, activated_at = now()
    WHERE lower(email) = lower($1) AND state = 'PENDING_VERIFICATION'
  `, [identity.email, identity.subject])
}
