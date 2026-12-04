import { randomUUID } from 'node:crypto'
import type { Firestore, Transaction } from 'firebase-admin/firestore'
import type { QualificationPolicy } from '../settings/qualification-policy.js'

const activePolicyRef = 'configuration/qualificationPolicy'

type StoredPolicy = QualificationPolicy & { state: 'ACTIVE' | 'RETIRED'; changedBy: string | null }

function now() {
  return new Date().toISOString()
}

function policyFrom(value: unknown): StoredPolicy | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.version !== 'number' || typeof record.minimumContractValue !== 'number') return null
  return {
    id: record.id,
    version: record.version,
    minimumContractValue: record.minimumContractValue,
    effectiveAt: typeof record.effectiveAt === 'string' ? record.effectiveAt : null,
    state: record.state === 'RETIRED' ? 'RETIRED' : 'ACTIVE',
    changedBy: typeof record.changedBy === 'string' ? record.changedBy : null,
  }
}

function publicPolicy(policy: StoredPolicy): QualificationPolicy {
  return { id: policy.id, version: policy.version, minimumContractValue: policy.minimumContractValue, effectiveAt: policy.effectiveAt }
}

function bootstrapPolicy(timestamp: string): StoredPolicy {
  return { id: randomUUID(), version: 1, minimumContractValue: 15_000, effectiveAt: timestamp, state: 'ACTIVE', changedBy: null }
}

function policyDocumentPath(id: string) {
  return `qualificationPolicies/${id}`
}

async function readOrCreatePolicy(transaction: Transaction, database: Firestore, timestamp: string) {
  const activeRef = database.doc(activePolicyRef)
  const snapshot = await transaction.get(activeRef)
  const policy = policyFrom(snapshot.data())
  if (policy) return { policy, created: false, activeRef }
  return { policy: bootstrapPolicy(timestamp), created: true, activeRef }
}

export async function getFirestoreActiveQualificationPolicy(database: Firestore): Promise<QualificationPolicy> {
  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { policy, created, activeRef } = await readOrCreatePolicy(transaction, database, timestamp)
    if (created) {
      const auditId = randomUUID()
      transaction.set(activeRef, policy)
      transaction.set(database.doc(policyDocumentPath(policy.id)), policy)
      transaction.set(database.doc(`auditEvents/${auditId}`), {
        id: auditId, actorId: null, eventType: 'qualification_policy.initialized', entityType: 'qualification_policy', entityId: policy.id,
        beforeState: null, afterState: publicPolicy(policy), occurredAt: timestamp,
      })
    }
    return publicPolicy(policy)
  })
}

export async function setFirestoreMinimumContractValue(
  database: Firestore,
  minimumContractValue: number,
  identity: { subject: string; email: string },
): Promise<QualificationPolicy> {
  if (!Number.isFinite(minimumContractValue) || minimumContractValue < 0) throw new Error('Minimum contract value must be a non-negative finite number.')

  return database.runTransaction(async (transaction) => {
    const timestamp = now()
    const { policy: current, created, activeRef } = await readOrCreatePolicy(transaction, database, timestamp)
    if (current.minimumContractValue === minimumContractValue) {
      if (created) {
        transaction.set(activeRef, current)
        transaction.set(database.doc(policyDocumentPath(current.id)), current)
      }
      return publicPolicy(current)
    }

    const next: StoredPolicy = {
      id: randomUUID(), version: current.version + 1, minimumContractValue, effectiveAt: timestamp, state: 'ACTIVE', changedBy: identity.subject,
    }
    transaction.set(database.doc(policyDocumentPath(current.id)), { ...current, state: 'RETIRED' }, { merge: true })
    transaction.set(database.doc(policyDocumentPath(next.id)), next)
    transaction.set(activeRef, next)
    const auditId = randomUUID()
    transaction.set(database.doc(`auditEvents/${auditId}`), {
      id: auditId, actorId: identity.subject, actorEmail: identity.email.toLowerCase(), eventType: 'qualification_policy.updated', entityType: 'qualification_policy', entityId: next.id,
      beforeState: publicPolicy(current), afterState: publicPolicy(next), occurredAt: timestamp,
    })
    return publicPolicy(next)
  })
}
