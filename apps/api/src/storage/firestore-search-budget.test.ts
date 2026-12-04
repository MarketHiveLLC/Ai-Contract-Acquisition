import type { Firestore } from 'firebase-admin/firestore'
import { describe, expect, it } from 'vitest'
import { reserveSearchQueries } from './firestore-search-budget.js'

function databaseFor(data: Record<string, unknown> | undefined) {
  const state = { ...data }
  const db = {
    doc: (path: string) => ({ path }),
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => callback({
      get: async () => ({ exists: Boolean(data), data: () => data ? state : undefined }),
      update: (_ref: unknown, update: Record<string, unknown>) => Object.assign(state, update),
    }),
  } as unknown as Firestore
  return { db, state }
}

describe('search query budget reservations', () => {
  it('reserves estimated query costs and rejects reservations beyond the limit', async () => {
    const { db, state } = databaseFor({ baselineVerified: true, baselineMicros: 9_990_000, reservedMicros: 0 })
    await expect(reserveSearchQueries(db, { month: '2026-11', queryCount: 2, costMicrosPerQuery: 4_000, hardLimitMicros: 10_000_000 })).resolves.toMatchObject({ remainingMicros: 2_000 })
    expect(state.reservedMicros).toBe(8_000)
    await expect(reserveSearchQueries(db, { month: '2026-11', queryCount: 1, costMicrosPerQuery: 4_000, hardLimitMicros: 10_000_000 })).rejects.toThrow('allowance has been reached')
  })

  it('fails closed when the starting month has no verified baseline', async () => {
    const { db } = databaseFor(undefined)
    await expect(reserveSearchQueries(db, { month: '2026-11', queryCount: 1, costMicrosPerQuery: 4_000, hardLimitMicros: 10_000_000 })).rejects.toThrow('baseline is not configured')
  })
})
