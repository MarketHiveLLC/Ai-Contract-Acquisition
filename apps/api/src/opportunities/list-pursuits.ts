import type { Pool } from 'pg'
import { pursuitStages, type PursuitStage } from '../domain/pursuit.js'

export const activePursuitStages = pursuitStages.filter((stage) => !['SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED'].includes(stage)) as PursuitStage[]
export type PursuitFilters = { stage?: PursuitStage; query?: string }
export type PipelinePursuit = {
  id: string; opportunityId: string; title: string; clientName: string; contractType: string; currentStage: PursuitStage; estimatedValue: number
  nextAction: string; nextActionDueAt: string | null; stageEnteredAt: string; updatedAt: string
}

type PursuitRow = Omit<PipelinePursuit, 'estimatedValue' | 'nextActionDueAt' | 'stageEnteredAt' | 'updatedAt'> & { estimatedValue: number; nextActionDueAt: Date | null; stageEnteredAt: Date; updatedAt: Date }

export async function listPursuits(pool: Pool, filters: PursuitFilters): Promise<PipelinePursuit[]> {
  const terms: string[] = ["o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')", 'o.deleted_at IS NULL']
  const values: unknown[] = []
  const bind = (value: unknown) => { values.push(value); return `$${values.length}` }
  if (filters.stage) terms.push(`p.current_stage = ${bind(filters.stage)}::pursuit_stage`)
  if (filters.query) {
    const query = bind(`%${filters.query.trim()}%`)
    terms.push(`(o.title ILIKE ${query} OR c.canonical_name ILIKE ${query} OR p.next_action ILIKE ${query})`)
  }
  const result = await pool.query<PursuitRow>(`
    SELECT p.id, o.id AS "opportunityId", o.title, c.canonical_name AS "clientName", o.contract_type AS "contractType",
      p.current_stage AS "currentStage", p.estimated_value::float8 AS "estimatedValue", p.next_action AS "nextAction",
      p.next_action_due_at AS "nextActionDueAt", p.updated_at AS "updatedAt",
      COALESCE(stage_entered.transitioned_at, p.created_at) AS "stageEnteredAt"
    FROM pursuit p
    JOIN opportunity o ON o.id = p.opportunity_id
    JOIN client c ON c.id = o.client_id
    LEFT JOIN LATERAL (
      SELECT transitioned_at FROM stage_transition
      WHERE pursuit_id = p.id AND to_stage = p.current_stage
      ORDER BY transitioned_at DESC LIMIT 1
    ) stage_entered ON true
    WHERE ${terms.join(' AND ')}
    ORDER BY p.next_action_due_at ASC NULLS LAST, p.updated_at DESC
    LIMIT 200
  `, values)
  return result.rows.map((row) => ({
    ...row,
    nextActionDueAt: row.nextActionDueAt?.toISOString() ?? null,
    stageEnteredAt: row.stageEnteredAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}
