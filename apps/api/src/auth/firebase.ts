import { getAuth } from 'firebase-admin/auth'
import { getFirebaseAdminApp } from '../storage/firestore.js'

export type VerifiedIdentity = { subject: string; email: string; emailVerified: boolean }

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedIdentity> {
  try {
    const decoded = await getAuth(getFirebaseAdminApp()).verifyIdToken(token, true)
    if (!decoded.email) throw new Error('The identity token has no email address.')
    return { subject: decoded.uid, email: decoded.email, emailVerified: decoded.email_verified === true }
  } catch (error) {
    if (error instanceof Error && error.message.includes('Firebase project configuration is required')) {
      throw new Error('Firebase Authentication is not configured.')
    }
    throw error
  }
}
