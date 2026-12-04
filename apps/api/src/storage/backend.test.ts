import { describe, expect, it } from 'vitest'
import { getPersistenceBackend, PersistenceConfigurationError } from './backend.js'

describe('persistence backend selection', () => {
  it('keeps PostgreSQL as the safe default during migration', () => expect(getPersistenceBackend({})).toBe('postgres'))
  it('requires an explicit Firestore selection', () => expect(getPersistenceBackend({ PERSISTENCE_BACKEND: 'firestore' })).toBe('firestore'))
  it('rejects an unknown backend', () => expect(() => getPersistenceBackend({ PERSISTENCE_BACKEND: 'sqlite' })).toThrow(PersistenceConfigurationError))
})
