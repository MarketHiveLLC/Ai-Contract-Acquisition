import type { Pool } from 'pg'
import { canonicalOpportunitySourceUrl } from '../discovery/saved-opportunity-index.js'

export const opportunityStatuses = ['NEW', 'RESEARCHING', 'QUALIFIED', 'NURTURE', 'REJECTED', 'DISQUALIFIED'] as const
export const opportunityTypes = ['REFERRAL', 'DIRECT_PRIVATE', 'PRIVATE_RFP', 'MARKETPLACE', 'SUBCONTRACT'] as const
export type OpportunityStatus = (typeof opportunityStatuses)[number]
export type OpportunityType = (typeof opportunityTypes)[number]

export type OpportunityFilters = { status?: OpportunityStatus; contractType?: OpportunityType; minimumValue?: number; query?: string }
export type OpportunitySummary = { id: string; title: string; clientName: string; contractType: OpportunityType; status: OpportunityStatus; estimatedValue: number | null; valueLowerBound: number | null; jurisdiction: string | null; score: number | null; grade: string | null; qualificationCode: string | null; createdAt: string }

type OpportunityRow = Omit<OpportunitySummary, 'estimatedValue' | 'valueLowerBound' | 'score' | 'createdAt'> & { estimatedValue: number | null; valueLowerBound: number | null; score: number | null; createdAt: Date }

export async function listOpportunities(pool: Pool, filters: OpportunityFilters): Promise<OpportunitySummary[]> {
  const terms: string[] = ["o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')", 'o.deleted_at IS NULL']
  const values: unknown[] = []
  const bind = (value: unknown) => { values.push(value); return `$${values.length}` }
  if (filters.status) terms.push(`o.status = ${bind(filters.status)}::opportunity_status`)
  if (filters.contractType) terms.push(`o.contract_type = ${bind(filters.contractType)}::contract_type`)
  if (filters.minimumValue !== undefined) terms.push(`COALESCE(o.value_lower_bound, o.estimated_value, 0) >= ${bind(filters.minimumValue)}`)
  if (filters.query) { const placeholder = bind(`%${filters.query.trim()}%`); terms.push(`(o.title ILIKE ${placeholder} OR c.canonical_name ILIKE ${placeholder})`) }
  const result = await pool.query<OpportunityRow>(`
    SELECT o.id, o.title, c.canonical_name AS "clientName", o.contract_type AS "contractType", o.status,
      o.estimated_value::float8 AS "estimatedValue", o.value_lower_bound::float8 AS "valueLowerBound", o.jurisdiction,
      latest_score.total_score::float8 AS score, latest_score.grade, latest_qualification.result->>'code' AS "qualificationCode", o.created_at AS "createdAt"
    FROM opportunity o
    JOIN client c ON c.id = o.client_id
    LEFT JOIN LATERAL (
      SELECT total_score, grade FROM scorecard WHERE opportunity_id = o.id ORDER BY calculated_at DESC LIMIT 1
    ) latest_score ON true
    LEFT JOIN LATERAL (
      SELECT result FROM qualification_result WHERE opportunity_id = o.id ORDER BY evaluated_at DESC LIMIT 1
    ) latest_qualification ON true
    WHERE ${terms.join(' AND ')}
    ORDER BY CASE o.contract_type
      WHEN 'REFERRAL' THEN 1 WHEN 'DIRECT_PRIVATE' THEN 2 WHEN 'PRIVATE_RFP' THEN 3
      WHEN 'MARKETPLACE' THEN 4 WHEN 'SUBCONTRACT' THEN 5 END,
      latest_score.total_score DESC NULLS LAST, o.created_at DESC
    LIMIT 100
  `, values)
  return result.rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
}

/** Source URLs of every saved record, including soft-deleted audit records, for discovery deduplication. */
export async function listSavedOpportunitySourceUrls(pool: Pool): Promise<Set<string>> {
  const result = await pool.query<{ source_url: string | null }>(`
    SELECT e.source_url
    FROM evidence e
    JOIN opportunity o ON o.source_record_id = e.source_record_id OR e.opportunity_id = o.id
    WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')
      AND e.source_url IS NOT NULL
  `)
  return new Set(result.rows.flatMap((row) => {
    const canonical = canonicalOpportunitySourceUrl(row.source_url)
    return canonical ? [canonical] : []
  }))
}
