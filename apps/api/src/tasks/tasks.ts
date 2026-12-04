import type { Pool } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'
import type { VerifiedIdentity } from '../auth/firebase.js'

export class TaskWorkflowError extends Error {}
export type TaskInput = { pursuitId: string; title: string; dueAt?: string | null }
export type ResearchTaskInput = { opportunityId: string; title: string; dueAt?: string | null }

export async function createTask(pool: Pool, input: TaskInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const pursuit = await client.query<{ opportunity_id: string }>(`
      SELECT p.opportunity_id FROM pursuit p JOIN opportunity o ON o.id = p.opportunity_id
      WHERE p.id = $1 AND o.contract_type <> 'STAFFING' FOR UPDATE
    `, [input.pursuitId])
    if (!pursuit.rows[0]) throw new TaskWorkflowError('The selected pursuit is unavailable for tasks.')
    const task = await client.query<{ id: string; due_at: Date | null }>(`
      INSERT INTO task (pursuit_id, owner_id, title, due_at) VALUES ($1, $2, $3, $4) RETURNING id, due_at
    `, [input.pursuitId, ownerId, input.title.trim(), input.dueAt ?? null])
    await client.query(`INSERT INTO activity (opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, 'TASK_CREATED', $3)`, [pursuit.rows[0].opportunity_id, input.pursuitId, JSON.stringify({ taskId: task.rows[0].id, title: input.title.trim() })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'task.created', 'task', $2, $3)`, [ownerId, task.rows[0].id, JSON.stringify({ pursuitId: input.pursuitId, dueAt: input.dueAt ?? null })])
    await client.query('COMMIT')
    return { id: task.rows[0].id, title: input.title.trim(), dueAt: task.rows[0].due_at?.toISOString() ?? null, completedAt: null }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}

export async function createResearchTask(pool: Pool, input: ResearchTaskInput, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const opportunity = await client.query<{ client_id: string }>(`
      SELECT o.client_id
      FROM opportunity o
      LEFT JOIN pursuit p ON p.opportunity_id = o.id
      WHERE o.id = $1
        AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')
        AND o.status IN ('NEW', 'RESEARCHING', 'NURTURE')
        AND p.id IS NULL
      FOR UPDATE OF o
    `, [input.opportunityId])
    if (!opportunity.rows[0]) throw new TaskWorkflowError('Research tasks can only be added to an unapproved opportunity under review.')
    const task = await client.query<{ id: string; due_at: Date | null }>(`
      INSERT INTO task (opportunity_id, owner_id, title, due_at)
      VALUES ($1, $2, $3, $4)
      RETURNING id, due_at
    `, [input.opportunityId, ownerId, input.title.trim(), input.dueAt ?? null])
    await client.query(`INSERT INTO activity (client_id, opportunity_id, activity_type, details) VALUES ($1, $2, 'RESEARCH_TASK_CREATED', $3)`, [opportunity.rows[0].client_id, input.opportunityId, JSON.stringify({ taskId: task.rows[0].id, title: input.title.trim() })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, 'research_task.created', 'task', $2, $3)`, [ownerId, task.rows[0].id, JSON.stringify({ opportunityId: input.opportunityId, dueAt: input.dueAt ?? null })])
    await client.query('COMMIT')
    return { id: task.rows[0].id, title: input.title.trim(), dueAt: task.rows[0].due_at?.toISOString() ?? null, completedAt: null }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}

export async function completeTask(pool: Pool, taskId: string, identity: Pick<VerifiedIdentity, 'subject' | 'email'>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ownerId = await ensureOwnerUser(client, identity)
    const task = await client.query<{ id: string; pursuit_id: string | null; opportunity_id: string; completed_at: Date | null }>(`
      SELECT t.id, t.pursuit_id, COALESCE(t.opportunity_id, p.opportunity_id) AS opportunity_id, t.completed_at
      FROM task t
      LEFT JOIN pursuit p ON p.id = t.pursuit_id
      JOIN opportunity o ON o.id = COALESCE(t.opportunity_id, p.opportunity_id)
      WHERE t.id = $1 AND o.contract_type NOT IN ('STAFFING', 'GOVERNMENT')
      FOR UPDATE OF t
    `, [taskId])
    if (!task.rows[0]) throw new TaskWorkflowError('The task was not found.')
    if (task.rows[0].completed_at) throw new TaskWorkflowError('This task is already complete.')
    const completed = await client.query<{ completed_at: Date }>('UPDATE task SET completed_at = now() WHERE id = $1 RETURNING completed_at', [taskId])
    const activityType = task.rows[0].pursuit_id ? 'TASK_COMPLETED' : 'RESEARCH_TASK_COMPLETED'
    await client.query(`INSERT INTO activity (opportunity_id, pursuit_id, activity_type, details) VALUES ($1, $2, $3, $4)`, [task.rows[0].opportunity_id, task.rows[0].pursuit_id, activityType, JSON.stringify({ taskId })])
    await client.query(`INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, after_state) VALUES ($1, $2, 'task', $3, $4)`, [ownerId, task.rows[0].pursuit_id ? 'task.completed' : 'research_task.completed', taskId, JSON.stringify({ completedAt: completed.rows[0].completed_at.toISOString() })])
    await client.query('COMMIT')
    return { id: taskId, completedAt: completed.rows[0].completed_at.toISOString() }
  } catch (error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
}

export async function listTasksForPursuit(pool: Pool, pursuitId: string) {
  const result = await pool.query<{ id: string; title: string; due_at: Date | null; completed_at: Date | null; created_at: Date }>('SELECT id, title, due_at, completed_at, created_at FROM task WHERE pursuit_id = $1 ORDER BY completed_at NULLS FIRST, due_at ASC NULLS LAST, created_at DESC', [pursuitId])
  return result.rows.map((row) => ({ id: row.id, title: row.title, dueAt: row.due_at?.toISOString() ?? null, completedAt: row.completed_at?.toISOString() ?? null, createdAt: row.created_at.toISOString() }))
}

export async function listTasksForOpportunity(pool: Pool, opportunityId: string) {
  const result = await pool.query<{ id: string; title: string; due_at: Date | null; completed_at: Date | null; created_at: Date }>(`
    SELECT id, title, due_at, completed_at, created_at
    FROM task
    WHERE opportunity_id = $1
    ORDER BY completed_at NULLS FIRST, due_at ASC NULLS LAST, created_at DESC
  `, [opportunityId])
  return result.rows.map((row) => ({ id: row.id, title: row.title, dueAt: row.due_at?.toISOString() ?? null, completedAt: row.completed_at?.toISOString() ?? null, createdAt: row.created_at.toISOString() }))
}
