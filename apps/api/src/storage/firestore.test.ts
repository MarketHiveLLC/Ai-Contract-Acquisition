import { describe, expect, it } from 'vitest'
import { getFirestoreReadiness } from './firestore.js'

describe('Firestore persistence boundary', () => {
  it('fails closed when a project or server credential source is absent', () => {
    expect(getFirestoreReadiness({})).toMatchObject({
      status: 'NOT_CONFIGURED',
      accessModel: 'SERVER_ONLY',
      projectConfigured: false,
      credentialSourceConfigured: false,
    })
  })

  it('reports server readiness without exposing a credential path', () => {
    const readiness = getFirestoreReadiness({
      FIREBASE_PROJECT_ID: 'contract-acquisition-agent',
      GOOGLE_APPLICATION_CREDENTIALS: '/secure/firebase-admin.json',
    })

    expect(readiness).toMatchObject({
      status: 'SERVER_READY',
      accessModel: 'SERVER_ONLY',
      projectConfigured: true,
      credentialSourceConfigured: true,
    })
    expect(JSON.stringify(readiness)).not.toContain('firebase-admin.json')
  })

  it('supports workload identity without a downloaded key', () => {
    expect(getFirestoreReadiness({
      FIREBASE_PROJECT_ID: 'contract-acquisition-agent',
      FIREBASE_ADMIN_USE_APPLICATION_DEFAULT_CREDENTIALS: 'true',
    }).status).toBe('SERVER_READY')
  })
})
