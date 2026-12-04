import { randomUUID } from 'node:crypto'
import type { Firestore, Transaction } from 'firebase-admin/firestore'
import { createDefaultSearchTerms, searchTermCategories, type SearchProfile, type SearchProfileInput, type SearchTerm, type SearchTermCategory } from '../settings/search-profile.js'

const activeProfileRef = 'configuration/searchProfile'
type StoredProfile = SearchProfile & { state: 'ACTIVE' | 'RETIRED'; changedBy: string | null }

function now() { return new Date().toISOString() }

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

function profileFrom(value: unknown): StoredProfile | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.version !== 'number') return null
  return {
    id: record.id,
    version: record.version,
    terms: termsFrom(record.terms),
    effectiveAt: typeof record.effectiveAt === 'string' ? record.effectiveAt : null,
    state: record.state === 'RETIRED' ? 'RETIRED' : 'ACTIVE',
    changedBy: typeof record.changedBy === 'string' ? record.changedBy : null,
  }
}

function publicProfile(profile: StoredProfile): SearchProfile {
  return { id: profile.id, version: profile.version, terms: profile.terms, effectiveAt: profile.effectiveAt }
}

function bootstrapProfile(timestamp: string): StoredProfile {
  return {
    id: randomUUID(), version: 1, effectiveAt: timestamp, state: 'ACTIVE', changedBy: null,
    terms: createDefaultSearchTerms(),
  }
}

async function readOrCreate(transaction: Transaction, database: Firestore, timestamp: string) {
  const activeRef = database.doc(activeProfileRef)
  const profile = profileFrom((await transaction.get(activeRef)).data())
  return { activeRef, profile: profile ?? bootstrapProfile(timestamp), created: !profile }
}

export async function getFirestoreActiveSearchProfile(database: Firestore): Promise<SearchProfile> {
  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { activeRef, profile, created } = await readOrCreate(transaction, database, timestamp)
    if (created) {
      const auditId = randomUUID()
      transaction.set(activeRef, profile)
      transaction.set(database.doc(`searchProfiles/${profile.id}`), profile)
      transaction.set(database.doc(`auditEvents/${auditId}`), {
        id: auditId, actorId: null, eventType: 'search_profile.initialized', entityType: 'search_profile', entityId: profile.id,
        beforeState: null, afterState: publicProfile(profile), occurredAt: timestamp,
      })
    }
    return publicProfile(profile)
  })
}

export type SearchSuggestionExecution = {
  profileVersion: number
  focusLength: number
  requestedBy: { subject: string; email: string }
}

/**
 * Persist execution metadata, never the prompt, API key, or raw model text.
 * This is enough to audit a paid suggestion request without retaining more
 * user configuration than necessary.
 */
export async function startFirestoreSearchSuggestionExecution(database: Firestore, execution: SearchSuggestionExecution) {
  const id = randomUUID()
  const startedAt = now()
  await database.doc(`aiExecutions/${id}`).set({
    id, workflow: 'search-term-suggestions.v1', status: 'RUNNING', profileVersion: execution.profileVersion,
    focusLength: execution.focusLength, requestedBy: execution.requestedBy.subject,
    requestedByEmail: execution.requestedBy.email.toLowerCase(), startedAt,
  })
  return { id, startedAt }
}

export async function finishFirestoreSearchSuggestionExecution(
  database: Firestore,
  executionId: string,
  outcome: { status: 'SUCCEEDED'; model: string; suggestionCount: number } | { status: 'FAILED'; errorCode: string },
) {
  await database.doc(`aiExecutions/${executionId}`).set({ ...outcome, completedAt: now() }, { merge: true })
}

export async function setFirestoreSearchProfile(
  database: Firestore,
  input: SearchProfileInput,
  identity: { subject: string; email: string },
): Promise<SearchProfile> {
  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { activeRef, profile: current, created } = await readOrCreate(transaction, database, timestamp)
    const currentPublic = publicProfile(current)
    if (JSON.stringify(currentPublic.terms) === JSON.stringify(input.terms)) {
      if (created) {
        transaction.set(activeRef, current)
        transaction.set(database.doc(`searchProfiles/${current.id}`), current)
      }
      return currentPublic
    }
    const next: StoredProfile = {
      id: randomUUID(), version: current.version + 1, terms: input.terms, effectiveAt: timestamp,
      state: 'ACTIVE', changedBy: identity.subject,
    }
    transaction.set(database.doc(`searchProfiles/${current.id}`), { ...current, state: 'RETIRED' }, { merge: true })
    transaction.set(database.doc(`searchProfiles/${next.id}`), next)
    transaction.set(activeRef, next)
    const auditId = randomUUID()
    transaction.set(database.doc(`auditEvents/${auditId}`), {
      id: auditId, actorId: identity.subject, actorEmail: identity.email.toLowerCase(), eventType: 'search_profile.updated', entityType: 'search_profile', entityId: next.id,
      beforeState: currentPublic, afterState: publicProfile(next), occurredAt: timestamp,
    })
    return publicProfile(next)
  })
}
