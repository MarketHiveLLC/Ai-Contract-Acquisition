import type { Pool, PoolClient } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'

export type QualificationPolicy = {
  id: string
  version: number
  minimumContractValue: number
  effectiveAt: string | null
}

type PolicyRow = {
  id: string
  version: number
  minimum_contract_value: string
  effective_at: Date | null
}

function toPolicy(row: PolicyRow): QualificationPolicy {
  return {
    id: row.id,
    version: row.version,
    minimumContractValue: Number(row.minimum_contract_value),
    effectiveAt: row.effective_at?.toISOString() ?? null,
  }
}

export async function getActiveQualificationPolicy(pool: Pool): Promise<QualificationPolicy> {
  const result = await pool.query<PolicyRow>(`
    SELECT id, version, minimum_contract_value, effective_at
    FROM qualification_policy
    WHERE state = 'ACTIVE'
    LIMIT 1
  `)
  if (!result.rows[0]) throw new Error('No active qualification policy is configured.')
  return toPolicy(result.rows[0])
}

export async function setMinimumContractValue(
  pool: Pool,
  minimumContractValue: number,
  identity: { subject: string; email: string },
): Promise<QualificationPolicy> {
  if (!Number.isFinite(minimumContractValue) || minimumContractValue < 0) {
    throw new Error('Minimum contract value must be a non-negative finite number.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(8234021)')
    const ownerId = await ensureOwnerUser(client, identity)
    const currentResult = await client.query<PolicyRow>(`
      SELECT id, version, minimum_contract_value, effective_at
      FROM qualification_policy
      WHERE state = 'ACTIVE'
      FOR UPDATE
    `)
    const current = currentResult.rows[0]
    if (!current) throw new Error('No active qualification policy is configured.')

    if (Number(current.minimum_contract_value) === minimumContractValue) {
      await client.query('COMMIT')
      return toPolicy(current)
    }

    await client.query("UPDATE qualification_policy SET state = 'RETIRED' WHERE id = $1", [current.id])
    const nextResult = await client.query<PolicyRow>(`
      INSERT INTO qualification_policy (version, state, minimum_contract_value, effective_at, changed_by)
      VALUES ($1, 'ACTIVE', $2, now(), $3)
      RETURNING id, version, minimum_contract_value, effective_at
    `, [current.version + 1, minimumContractValue, ownerId])
    const next = nextResult.rows[0]
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state)
      VALUES ($1, 'qualification_policy.updated', 'qualification_policy', $2, $3, $4)
    `, [
      ownerId,
      next.id,
      JSON.stringify({ version: current.version, minimumContractValue: Number(current.minimum_contract_value) }),
      JSON.stringify({ version: next.version, minimumContractValue }),
    ])
    await client.query('COMMIT')
    return toPolicy(next)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
