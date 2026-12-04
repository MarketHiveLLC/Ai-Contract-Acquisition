import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { ensureOwnerUser } from '../auth/owner-user.js'

export const searchTermCategories = ['CUSTOM_SOFTWARE', 'AI_AUTOMATION', 'CLOUD_DATA', 'PRIVATE_PROCUREMENT', 'PARTNERSHIPS'] as const

export type SearchTermCategory = typeof searchTermCategories[number]

export type SearchTerm = {
  id: string
  term: string
  category: SearchTermCategory
  active: boolean
}

export type SearchProfile = {
  id: string
  version: number
  terms: SearchTerm[]
  effectiveAt: string | null
}

export type SearchProfileInput = Pick<SearchProfile, 'terms'>

/**
 * The owner may edit this list through Settings. These phrases are only search
 * inputs: they do not approve a source, prove delivery capability, or cause an
 * external query to run on their own.
 */
export const defaultSearchTerms: Omit<SearchTerm, 'id'>[] = [
  { term: 'Custom software development project', category: 'CUSTOM_SOFTWARE', active: true },
  { term: 'Seeking software development partner', category: 'CUSTOM_SOFTWARE', active: true },
  { term: 'Enterprise application development RFP', category: 'CUSTOM_SOFTWARE', active: true },
  { term: 'Business application modernization', category: 'CUSTOM_SOFTWARE', active: true },
  { term: 'Internal software development project', category: 'CUSTOM_SOFTWARE', active: true },
  { term: 'AI automation implementation', category: 'AI_AUTOMATION', active: true },
  { term: 'Enterprise AI integration partner', category: 'AI_AUTOMATION', active: true },
  { term: 'AI agent development project', category: 'AI_AUTOMATION', active: true },
  { term: 'Business workflow automation', category: 'AI_AUTOMATION', active: true },
  { term: 'Intelligent document processing implementation', category: 'AI_AUTOMATION', active: true },
  { term: 'Google Cloud application development', category: 'CLOUD_DATA', active: true },
  { term: 'Cloud migration implementation project', category: 'CLOUD_DATA', active: true },
  { term: 'Data engineering consulting project', category: 'CLOUD_DATA', active: true },
  { term: 'Enterprise data integration', category: 'CLOUD_DATA', active: true },
  { term: 'Business intelligence dashboard development', category: 'CLOUD_DATA', active: true },
  { term: 'Private software development RFP', category: 'PRIVATE_PROCUREMENT', active: true },
  { term: 'Seeking technology implementation vendor', category: 'PRIVATE_PROCUREMENT', active: true },
  { term: 'Request for proposal AI solution', category: 'PRIVATE_PROCUREMENT', active: true },
  { term: 'Fixed-price software project', category: 'PRIVATE_PROCUREMENT', active: true },
  { term: 'Milestone-based technology development', category: 'PRIVATE_PROCUREMENT', active: true },
  { term: 'Software implementation delivery partner', category: 'PARTNERSHIPS', active: true },
  { term: 'Technology development subcontract', category: 'PARTNERSHIPS', active: true },
  { term: 'Consulting agency software delivery partner', category: 'PARTNERSHIPS', active: true },
  { term: 'AI implementation subcontractor', category: 'PARTNERSHIPS', active: true },
]

/**
 * Always create fresh ids when restoring the approved baseline. A restored
 * profile is a new, auditable configuration version, not a mutation of a
 * historic version or an implicit bootstrap.
 */
export function createDefaultSearchTerms(): SearchTerm[] {
  return defaultSearchTerms.map((term) => ({ id: randomUUID(), ...term }))
}

type ProfileRow = {
  id: string
  version: number
  terms: unknown
  effective_at: Date | null
}

function termsFrom(value: unknown): SearchTerm[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const term = item as Record<string, unknown>
    if (
      typeof term.id !== 'string' || typeof term.term !== 'string' || typeof term.active !== 'boolean'
      || !searchTermCategories.includes(term.category as SearchTermCategory)
    ) return []
    return [{ id: term.id, term: term.term, category: term.category as SearchTermCategory, active: term.active }]
  })
}

function toProfile(row: ProfileRow): SearchProfile {
  return { id: row.id, version: row.version, terms: termsFrom(row.terms), effectiveAt: row.effective_at?.toISOString() ?? null }
}

function defaultTermsJson() {
  return JSON.stringify(createDefaultSearchTerms())
}

async function insertDefaultProfile(pool: Pool | PoolClient): Promise<SearchProfile> {
  const result = await pool.query<ProfileRow>(`
    INSERT INTO search_profile (version, state, terms, effective_at)
    VALUES (1, 'ACTIVE', $1::jsonb, now())
    ON CONFLICT (version) DO NOTHING
    RETURNING id, version, terms, effective_at
  `, [defaultTermsJson()])
  if (result.rows[0]) return toProfile(result.rows[0])

  const existing = await pool.query<ProfileRow>(`
    SELECT id, version, terms, effective_at FROM search_profile WHERE state = 'ACTIVE' LIMIT 1
  `)
  if (!existing.rows[0]) throw new Error('No active search profile is configured.')
  return toProfile(existing.rows[0])
}

export async function getActiveSearchProfile(pool: Pool): Promise<SearchProfile> {
  const result = await pool.query<ProfileRow>(`
    SELECT id, version, terms, effective_at FROM search_profile WHERE state = 'ACTIVE' LIMIT 1
  `)
  return result.rows[0] ? toProfile(result.rows[0]) : insertDefaultProfile(pool)
}

export async function setSearchProfile(pool: Pool, input: SearchProfileInput, identity: { subject: string; email: string }): Promise<SearchProfile> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(8234023)')
    const ownerId = await ensureOwnerUser(client, identity)
    const currentResult = await client.query<ProfileRow>(`
      SELECT id, version, terms, effective_at FROM search_profile WHERE state = 'ACTIVE' FOR UPDATE
    `)
    // Keep the bootstrap write on this transaction connection. In particular,
    // do not acquire a second pool connection while this one owns the advisory
    // lock; that could leave two first-write callers waiting on one another.
    const current = currentResult.rows[0] ? toProfile(currentResult.rows[0]) : await insertDefaultProfile(client)
    if (JSON.stringify(current.terms) === JSON.stringify(input.terms)) {
      await client.query('COMMIT')
      return current
    }
    await client.query("UPDATE search_profile SET state = 'RETIRED' WHERE id = $1", [current.id])
    const nextResult = await client.query<ProfileRow>(`
      INSERT INTO search_profile (version, state, terms, effective_at, changed_by)
      VALUES ($1, 'ACTIVE', $2::jsonb, now(), $3)
      RETURNING id, version, terms, effective_at
    `, [current.version + 1, JSON.stringify(input.terms), ownerId])
    const next = toProfile(nextResult.rows[0])
    await client.query(`
      INSERT INTO audit_event (actor_id, event_type, entity_type, entity_id, before_state, after_state)
      VALUES ($1, 'search_profile.updated', 'search_profile', $2, $3, $4)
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
