import type { Pool } from 'pg'

export async function getTodayDashboard(pool: Pool) {
  const [metrics, nextActions, tasks, highValue] = await Promise.all([
    pool.query<{ active_count: string; active_value: string; overdue_count: string; due_today_count: string }>(`
      SELECT COUNT(*) FILTER (WHERE p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED')) AS active_count,
        COALESCE(SUM(p.estimated_value) FILTER (WHERE p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED')), 0) AS active_value,
        COUNT(*) FILTER (WHERE p.next_action_due_at < CURRENT_DATE AND p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED')) AS overdue_count,
        COUNT(*) FILTER (WHERE p.next_action_due_at >= CURRENT_DATE AND p.next_action_due_at < CURRENT_DATE + INTERVAL '1 day' AND p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED')) AS due_today_count
      FROM pursuit p JOIN opportunity o ON o.id = p.opportunity_id WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')
    `),
    pool.query<{ pursuit_id: string; opportunity_id: string; title: string; client_name: string; current_stage: string; next_action: string; next_action_due_at: Date | null }>(`
      SELECT p.id AS pursuit_id, o.id AS opportunity_id, o.title, c.canonical_name AS client_name, p.current_stage, p.next_action, p.next_action_due_at
      FROM pursuit p JOIN opportunity o ON o.id = p.opportunity_id JOIN client c ON c.id = o.client_id
      WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND p.current_stage NOT IN ('SIGNED', 'LOST', 'NURTURE', 'NO_RESPONSE', 'WITHDRAWN', 'DISQUALIFIED')
      ORDER BY p.next_action_due_at ASC NULLS LAST, p.updated_at DESC LIMIT 8
    `),
    pool.query<{ id: string; pursuit_id: string; opportunity_id: string; title: string; task_title: string; due_at: Date | null }>(`
      SELECT t.id, t.pursuit_id, p.opportunity_id, o.title, t.title AS task_title, t.due_at
      FROM task t JOIN pursuit p ON p.id = t.pursuit_id JOIN opportunity o ON o.id = p.opportunity_id
      WHERE t.completed_at IS NULL AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')
      ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC LIMIT 8
    `),
    pool.query<{ opportunity_id: string; title: string; client_name: string; score: string; estimated_value: string | null; contract_type: string }>(`
      SELECT o.id AS opportunity_id, o.title, c.canonical_name AS client_name, s.total_score AS score, o.estimated_value, o.contract_type
      FROM opportunity o JOIN client c ON c.id = o.client_id
      JOIN LATERAL (SELECT total_score FROM scorecard WHERE opportunity_id = o.id ORDER BY calculated_at DESC LIMIT 1) s ON true
      WHERE o.contract_type NOT IN ('STAFFING', 'GOVERNMENT') AND o.status = 'QUALIFIED'
      ORDER BY s.total_score DESC, o.estimated_value DESC NULLS LAST LIMIT 5
    `),
  ])
  const summary = metrics.rows[0]
  return {
    metrics: { activePursuits: Number(summary.active_count), activeValue: Number(summary.active_value), overdueActions: Number(summary.overdue_count), dueToday: Number(summary.due_today_count) },
    nextActions: nextActions.rows.map((row) => ({ pursuitId: row.pursuit_id, opportunityId: row.opportunity_id, title: row.title, clientName: row.client_name, currentStage: row.current_stage, nextAction: row.next_action, dueAt: row.next_action_due_at?.toISOString() ?? null })),
    tasks: tasks.rows.map((row) => ({ id: row.id, pursuitId: row.pursuit_id, opportunityId: row.opportunity_id, title: row.title, taskTitle: row.task_title, dueAt: row.due_at?.toISOString() ?? null })),
    highValue: highValue.rows.map((row) => ({ opportunityId: row.opportunity_id, title: row.title, clientName: row.client_name, score: Number(row.score), estimatedValue: row.estimated_value ? Number(row.estimated_value) : null, contractType: row.contract_type })),
  }
}
