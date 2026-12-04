import { randomUUID } from 'node:crypto'
import type { Firestore, Transaction } from 'firebase-admin/firestore'
import { discoveryAccessMethods, discoverySourceCategories, discoverySourceStates, isProhibitedDiscoverySource, type DiscoveryPolicy, type DiscoveryPolicyInput, type DiscoverySourcePlan } from '../settings/discovery-policy.js'

const activePolicyRef = 'configuration/discoveryPolicy'
type StoredPolicy = DiscoveryPolicy & { state: 'ACTIVE' | 'RETIRED'; changedBy: string | null }

function now() { return new Date().toISOString() }

function sources(value: unknown): DiscoverySourcePlan[] {
  if (!Array.isArray(value)) return []
  return value.filter((source): source is DiscoverySourcePlan => Boolean(source) && typeof source === 'object'
    && typeof (source as DiscoverySourcePlan).id === 'string'
    && typeof (source as DiscoverySourcePlan).name === 'string'
    && typeof (source as DiscoverySourcePlan).urlPattern === 'string'
    && discoverySourceCategories.includes((source as DiscoverySourcePlan).category)
    && discoveryAccessMethods.includes((source as DiscoverySourcePlan).accessMethod)
    && discoverySourceStates.includes((source as DiscoverySourcePlan).state)
    && !isProhibitedDiscoverySource((source as DiscoverySourcePlan).urlPattern))
}

function policyFrom(value: unknown): StoredPolicy | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.version !== 'number' || record.intendedCadence !== 'TWICE_DAILY') return null
  return {
    id: record.id,
    version: record.version,
    executionMode: 'MANUAL_ONLY',
    intendedCadence: 'TWICE_DAILY',
    monthlyCostCeilingUsd: typeof record.monthlyCostCeilingUsd === 'number' ? record.monthlyCostCeilingUsd : null,
    sources: sources(record.sources),
    effectiveAt: typeof record.effectiveAt === 'string' ? record.effectiveAt : null,
    state: record.state === 'RETIRED' ? 'RETIRED' : 'ACTIVE',
    changedBy: typeof record.changedBy === 'string' ? record.changedBy : null,
  }
}

function publicPolicy(policy: StoredPolicy): DiscoveryPolicy {
  return {
    id: policy.id,
    version: policy.version,
    executionMode: 'MANUAL_ONLY',
    intendedCadence: policy.intendedCadence,
    monthlyCostCeilingUsd: policy.monthlyCostCeilingUsd,
    sources: policy.sources,
    effectiveAt: policy.effectiveAt,
  }
}

function bootstrapPolicy(timestamp: string): StoredPolicy {
  return {
    id: randomUUID(), version: 1, executionMode: 'MANUAL_ONLY', intendedCadence: 'TWICE_DAILY', monthlyCostCeilingUsd: null,
    sources: [], effectiveAt: timestamp, state: 'ACTIVE', changedBy: null,
  }
}

async function readOrCreatePolicy(transaction: Transaction, database: Firestore, timestamp: string) {
  const activeRef = database.doc(activePolicyRef)
  const stored = policyFrom((await transaction.get(activeRef)).data())
  return { activeRef, policy: stored ?? bootstrapPolicy(timestamp), created: !stored }
}

export async function getFirestoreActiveDiscoveryPolicy(database: Firestore): Promise<DiscoveryPolicy> {
  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { activeRef, policy, created } = await readOrCreatePolicy(transaction, database, timestamp)
    if (created) {
      const auditId = randomUUID()
      transaction.set(activeRef, policy)
      transaction.set(database.doc(`discoveryPolicies/${policy.id}`), policy)
      transaction.set(database.doc(`auditEvents/${auditId}`), {
        id: auditId, actorId: null, eventType: 'discovery_policy.initialized', entityType: 'discovery_policy', entityId: policy.id,
        beforeState: null, afterState: publicPolicy(policy), occurredAt: timestamp,
      })
    }
    return publicPolicy(policy)
  })
}

export async function setFirestoreDiscoveryPolicy(
  database: Firestore,
  input: DiscoveryPolicyInput,
  identity: { subject: string; email: string },
): Promise<DiscoveryPolicy> {
  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { activeRef, policy: current, created } = await readOrCreatePolicy(transaction, database, timestamp)
    const currentPublic = publicPolicy(current)
    const unchanged = currentPublic.intendedCadence === input.intendedCadence
      && currentPublic.monthlyCostCeilingUsd === input.monthlyCostCeilingUsd
      && JSON.stringify(currentPublic.sources) === JSON.stringify(input.sources)
    if (unchanged) {
      if (created) {
        transaction.set(activeRef, current)
        transaction.set(database.doc(`discoveryPolicies/${current.id}`), current)
      }
      return currentPublic
    }
    const next: StoredPolicy = {
      id: randomUUID(), version: current.version + 1, executionMode: 'MANUAL_ONLY', intendedCadence: input.intendedCadence,
      monthlyCostCeilingUsd: input.monthlyCostCeilingUsd, sources: input.sources, effectiveAt: timestamp, state: 'ACTIVE', changedBy: identity.subject,
    }
    transaction.set(database.doc(`discoveryPolicies/${current.id}`), { ...current, state: 'RETIRED' }, { merge: true })
    transaction.set(database.doc(`discoveryPolicies/${next.id}`), next)
    transaction.set(activeRef, next)
    const auditId = randomUUID()
    transaction.set(database.doc(`auditEvents/${auditId}`), {
      id: auditId, actorId: identity.subject, actorEmail: identity.email.toLowerCase(), eventType: 'discovery_policy.updated', entityType: 'discovery_policy', entityId: next.id,
      beforeState: currentPublic, afterState: publicPolicy(next), occurredAt: timestamp,
    })
    return publicPolicy(next)
  })
}
