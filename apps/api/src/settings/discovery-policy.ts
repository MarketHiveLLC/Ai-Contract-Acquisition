import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'

export const discoverySourceCategories = ['DIRECT_PRIVATE', 'PRIVATE_RFP', 'MARKETPLACE', 'SUBCONTRACT'] as const
export const discoveryAccessMethods = ['GOOGLE_AGENT_SEARCH', 'OFFICIAL_API', 'AUTHORIZED_ACCOUNT', 'MANUAL_REVIEW'] as const
export const discoverySourceStates = ['PROPOSED', 'MANUAL_ONLY', 'APPROVED_FOR_PREVIEW', 'DISABLED', 'REVOKED'] as const

/**
 * LinkedIn can be useful for a salesperson's own, human-led research, but its
 * terms do not allow this product to crawl or automate access to the site.
 * Keep the decision close to the policy model so an API caller cannot turn a
 * manual research note into a search connector by editing a browser request.
 */
export function isManualResearchOnlyDiscoverySource(value: string | null | undefined): boolean {
  const candidate = value?.trim().toLowerCase()
  if (!candidate) return false

  try {
    const parsed = new URL(candidate.includes('://') ? candidate : `https://${candidate}`)
    const hostname = parsed.hostname.replace(/^www\./, '')
    return hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com')
  } catch {
    const provider = candidate.replace(/[\s_-]/g, '')
    return provider === 'linkedin' || provider === 'linkedinsalesnavigator'
  }
}

/**
 * The owner has explicitly excluded Upwork from this product's discovery
 * strategy. Keep this check on the server (rather than only hiding it in the
 * UI) so it cannot be reintroduced through a hand-written API request.
 */
export function isProhibitedDiscoverySource(value: string | null | undefined): boolean {
  const candidate = value?.trim().toLowerCase()
  if (!candidate) return false

  try {
    const parsed = new URL(candidate.includes('://') ? candidate : `https://${candidate}`)
    const hostname = parsed.hostname.replace(/^www\./, '')
    return hostname === 'upwork.com' || hostname.endsWith('.upwork.com')
  } catch {
    const provider = candidate.replace(/[\s_-]/g, '')
    return provider === 'upwork' || provider === 'upworkmarketplace'
  }
}

export type DiscoverySourcePlan = {
  id: string
  name: string
  urlPattern: string
  category: typeof discoverySourceCategories[number]
  accessMethod: typeof discoveryAccessMethods[number]
  termsUrl: string | null
  notes: string | null
  monthlyCostCeilingUsd: number | null
  state: typeof discoverySourceStates[number]
}

export type DiscoveryPolicy = {
  id: string
  version: number
  executionMode: 'MANUAL_ONLY'
  intendedCadence: 'TWICE_DAILY'
  monthlyCostCeilingUsd: number | null
  sources: DiscoverySourcePlan[]
  effectiveAt: string | null
}

export type DiscoveryPolicyInput = Omit<DiscoveryPolicy, 'id' | 'version' | 'executionMode' | 'effectiveAt'>

type PolicyRow = {
  id: string
  version: number
  intended_cadence: 'TWICE_DAILY'
  monthly_cost_ceiling_usd: string | null
  source_plans: unknown
  effective_at: Date | null
}

function sourcePlans(value: unknown): DiscoverySourcePlan[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const source = item as Record<string, unknown>
    if (
      typeof source.id !== 'string' || typeof source.name !== 'string' || typeof source.urlPattern !== 'string'
      || !discoverySourceCategories.includes(source.category as typeof discoverySourceCategories[number])
      || !discoveryAccessMethods.includes(source.accessMethod as typeof discoveryAccessMethods[number])
      || !discoverySourceStates.includes(source.state as typeof discoverySourceStates[number])
    ) return []
    return [{
      id: source.id,
      name: source.name,
      urlPattern: source.urlPattern,
      category: source.category as DiscoverySourcePlan['category'],
      accessMethod: source.accessMethod as DiscoverySourcePlan['accessMethod'],
      termsUrl: typeof source.termsUrl === 'string' ? source.termsUrl : null,
      notes: typeof source.notes === 'string' ? source.notes : null,
      monthlyCostCeilingUsd: typeof source.monthlyCostCeilingUsd === 'number' ? source.monthlyCostCeilingUsd : null,
      state: source.state as DiscoverySourcePlan['state'],
    }]
  })
}

function toPolicy(row: PolicyRow): DiscoveryPolicy {
  return {
    id: row.id,
    version: row.version,
    executionMode: 'MANUAL_ONLY',
    intendedCadence: row.intended_cadence,
    monthlyCostCeilingUsd: row.monthly_cost_ceiling_usd === null ? null : Number(row.monthly_cost_ceiling_usd),
    sources: sourcePlans(row.source_plans),
    effectiveAt: row.effective_at?.toISOString() ?? null,
  }
}

export async function getActiveDiscoveryPolicy(pool: Pool): Promise<DiscoveryPolicy> {
  const result = await pool.query<PolicyRow>(`
    SELECT id, version, intended_cadence, monthly_cost_ceiling_usd, source_plans, effective_at
    FROM discovery_policy
    WHERE state = 'ACTIVE'
    LIMIT 1
  `)
  if (!result.rows[0]) throw new Error('No active discovery policy is configured.')
  return toPolicy(result.rows[0])
}

export async function setDiscoveryPolicy(pool: Pool, input: DiscoveryPolicyInput, identity: { subject: string; email: string }): Promise<DiscoveryPolicy> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(8234022)')
    const ownerId = await ensureOwnerUser(client, identity)
    const currentResult = await client.query<PolicyRow>(`
      SELECT id, version, intended_cadence, monthly_cost_ceiling_usd, source_plans, effective_at
      FROM discovery_policy
      WHERE state = 'ACTIVE'
      FOR UPDATE
    `)
    const currentRow = currentResult.rows[0]
    if (!currentRow) throw new Error('No active discovery policy is configured.')
    const current = toPolicy(currentRow)
    const unchanged = current.intendedCadence === input.intendedCadence
      && current.monthlyCostCeilingUsd === input.monthlyCostCeilingUsd
      && JSON.stringify(current.sources) === JSON.stringify(input.sources)
    if (unchanged) {
      await client.query('COMMIT')
      return current
    }

    await client.query("UPDATE discovery_policy SET state = 'RETIRED' WHERE id = $1", [current.id])
    const nextResult = await client.query<PolicyRow>(`
      INSERT INTO discovery_policy (version, state, intended_cadence, monthly_cost_ceiling_usd, source_plans, effective_at, changed_by)
      VALUES ($1, 'ACTIVE', $2, $3, $4, now(), $5)
      RETURNING id, version, intended_cadence, monthly_cost_ceiling_usd, source_plans, effective_at
    `, [current.version + 1, input.intendedCadence, input.monthlyCostCeilingUsd, JSON.stringify(input.sources), ownerId])
    const next = toPolicy(nextResult.rows[0])
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state)
      VALUES ($1, 'discovery_policy.updated', 'discovery_policy', $2, $3, $4)
    `, [ownerId, next.id, JSON.stringify(current), JSON.stringify(next)])
    await client.query('COMMIT')
    return next
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
