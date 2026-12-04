import type { Firestore } from 'firebase-admin/firestore'

export class SearchBudgetError extends Error {}

/**
 * Reserve estimated query spend before issuing a provider request. This caps
 * only queries that pass through this ledger, not Google index storage, other
 * applications, tax, billing adjustments, or direct provider requests.
 * A verified starting allowance must be provisioned for each billing month.
 */
export async function reserveSearchQueries(database: Firestore, input: { month: string; queryCount: number; costMicrosPerQuery: number; hardLimitMicros: number }) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || !Number.isSafeInteger(input.queryCount) || input.queryCount < 1 || !Number.isSafeInteger(input.costMicrosPerQuery) || input.costMicrosPerQuery < 1 || !Number.isSafeInteger(input.hardLimitMicros) || input.hardLimitMicros < 0) {
    throw new SearchBudgetError('Invalid search budget configuration.')
  }
  const requested = input.queryCount * input.costMicrosPerQuery
  if (!Number.isSafeInteger(requested)) throw new SearchBudgetError('Invalid search budget reservation.')
  const ref = database.doc(`discoverySearchBudgets/${input.month}`)
  return database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref)
    const data = snapshot.data()
    if (!snapshot.exists || !data || data.baselineVerified !== true || !Number.isSafeInteger(data.baselineMicros) || data.baselineMicros < 0 || !Number.isSafeInteger(data.reservedMicros) || data.reservedMicros < 0) {
      throw new SearchBudgetError('Search budget baseline is not configured for this billing month.')
    }
    const next = data.baselineMicros + data.reservedMicros + requested
    if (!Number.isSafeInteger(next) || next > input.hardLimitMicros) throw new SearchBudgetError('The monthly search query allowance has been reached.')
    transaction.update(ref, { reservedMicros: data.reservedMicros + requested, updatedAt: new Date().toISOString() })
    return { reservedMicros: data.reservedMicros + requested, remainingMicros: input.hardLimitMicros - next }
  })
}
