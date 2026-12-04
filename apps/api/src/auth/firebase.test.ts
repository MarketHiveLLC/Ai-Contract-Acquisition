import { describe, expect, it } from 'vitest'
import { verifyFirebaseIdToken } from './firebase.js'

describe('Firebase identity boundary', () => {
  it('fails closed when Firebase is not configured', async () => {
    const original = process.env.FIREBASE_PROJECT_ID
    delete process.env.FIREBASE_PROJECT_ID
    await expect(verifyFirebaseIdToken('not-a-token')).rejects.toThrow('not configured')
    if (original) process.env.FIREBASE_PROJECT_ID = original
  })
})
