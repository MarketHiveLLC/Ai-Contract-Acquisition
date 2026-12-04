export type PersistenceBackend = 'postgres' | 'firestore'

export class PersistenceConfigurationError extends Error {}

export function getPersistenceBackend(environment = process.env): PersistenceBackend {
  const backend = environment.PERSISTENCE_BACKEND?.trim().toLowerCase() || 'postgres'
  if (backend === 'postgres' || backend === 'firestore') return backend
  throw new PersistenceConfigurationError('PERSISTENCE_BACKEND must be either postgres or firestore.')
}
