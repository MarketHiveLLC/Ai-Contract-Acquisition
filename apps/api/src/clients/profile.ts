import type { Pool } from 'pg'

export class ClientNotFoundError extends Error {}
export type ClientFilters = { query?: string }

export async function listClients(pool: Pool, filters: ClientFilters) {
  const values: unknown[] = []
  const clauses: string[] = []
  if (filters.query) { values.push(`%${filters.query.trim()}%`); clauses.push(`(c.canonical_name ILIKE $${values.length} OR c.industry ILIKE $${values.length})`) }
  const result = await pool.query<{ id: string; canonical_name: string; industry: string | null; country_code: string | null; verification_status: string; opportunity_count: string; last_opportunity_at: Date | null }>(`
    SELECT c.id, c.canonical_name, c.industry, c.country_code, c.verification_status,
      COUNT(o.id) FILTER (WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND o.deleted_at IS NULL) AS opportunity_count,
      MAX(o.updated_at) FILTER (WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND o.deleted_at IS NULL) AS last_opportunity_at
    FROM client c LEFT JOIN opportunity o ON o.client_id = c.id
    ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
    GROUP BY c.id ORDER BY last_opportunity_at DESC NULLS LAST, c.canonical_name LIMIT 100
  `, values)
  return result.rows.map((row) => ({ id: row.id, name: row.canonical_name, industry: row.industry, countryCode: row.country_code, verificationStatus: row.verification_status, opportunityCount: Number(row.opportunity_count), lastOpportunityAt: row.last_opportunity_at?.toISOString() ?? null }))
}

export async function getClientProfile(pool: Pool, clientId: string) {
  const client = await pool.query<{ id: string; canonical_name: string; legal_name: string | null; website: string | null; country_code: string | null; industry: string | null; verification_status: string; created_at: Date }>('SELECT * FROM client WHERE id = $1', [clientId])
  const base = client.rows[0]
  if (!base) throw new ClientNotFoundError('Client was not found.')
  const [contacts, opportunities, referrals, activities] = await Promise.all([
    pool.query<{ id: string; full_name: string; role_title: string | null; country_code: string | null; verification_status: string; email: string | null; phone: string | null }>(`
      SELECT ct.id, ct.full_name, ct.role_title, ct.country_code, ct.verification_status,
        MAX(cp.value) FILTER (WHERE cp.channel = 'EMAIL') AS email, MAX(cp.value) FILTER (WHERE cp.channel = 'PHONE') AS phone
      FROM contact ct LEFT JOIN contact_point cp ON cp.contact_id = ct.id
      WHERE ct.client_id = $1 GROUP BY ct.id ORDER BY ct.created_at DESC
    `, [clientId]),
    pool.query<{ id: string; title: string; contract_type: string; status: string; estimated_value: string | null; current_stage: string | null; score: string | null; created_at: Date }>(`
      SELECT o.id, o.title, o.contract_type, o.status, o.estimated_value, p.current_stage,
        (SELECT total_score FROM scorecard WHERE opportunity_id = o.id ORDER BY calculated_at DESC LIMIT 1) AS score, o.created_at
      FROM opportunity o LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.client_id = $1 AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND o.deleted_at IS NULL ORDER BY o.created_at DESC
    `, [clientId]),
    pool.query<{ referrer_name: string; referrer_organization: string | null; relationship_strength: string; introduction_status: string; created_at: Date }>('SELECT referrer_name, referrer_organization, relationship_strength, introduction_status, created_at FROM referral WHERE client_id = $1 ORDER BY created_at DESC', [clientId]),
    pool.query<{ activity_type: string; occurred_at: Date }>(`
      SELECT a.activity_type, a.occurred_at FROM activity a
      LEFT JOIN opportunity o ON o.id = a.opportunity_id
      WHERE a.client_id = $1 OR o.client_id = $1 ORDER BY a.occurred_at DESC LIMIT 20
    `, [clientId]),
  ])
  return {
    client: { id: base.id, name: base.canonical_name, legalName: base.legal_name, website: base.website, countryCode: base.country_code, industry: base.industry, verificationStatus: base.verification_status, createdAt: base.created_at.toISOString() },
    contacts: contacts.rows.map((row) => ({ id: row.id, name: row.full_name, roleTitle: row.role_title, countryCode: row.country_code, verificationStatus: row.verification_status, email: row.email, phone: row.phone })),
    opportunities: opportunities.rows.map((row) => ({ id: row.id, title: row.title, contractType: row.contract_type, status: row.status, estimatedValue: row.estimated_value ? Number(row.estimated_value) : null, currentStage: row.current_stage, score: row.score ? Number(row.score) : null, createdAt: row.created_at.toISOString() })),
    referrals: referrals.rows.map((row) => ({ referrerName: row.referrer_name, referrerOrganization: row.referrer_organization, relationshipStrength: row.relationship_strength, introductionStatus: row.introduction_status, createdAt: row.created_at.toISOString() })),
    activities: activities.rows.map((row) => ({ type: row.activity_type, occurredAt: row.occurred_at.toISOString() })),
  }
}
