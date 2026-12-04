import { applicationDefault, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'

export type FirestoreReadiness = {
  status: 'NOT_CONFIGURED' | 'SERVER_READY'
  accessModel: 'SERVER_ONLY'
  projectConfigured: boolean
  credentialSourceConfigured: boolean
  message: string
}

export class FirestoreConfigurationError extends Error {}

function configured(value: string | undefined) {
  return Boolean(value?.trim())
}

export function getFirestoreReadiness(environment = process.env): FirestoreReadiness {
  const projectConfigured = configured(environment.FIREBASE_PROJECT_ID)
  const credentialSourceConfigured = configured(environment.GOOGLE_APPLICATION_CREDENTIALS)
    || environment.FIREBASE_ADMIN_USE_APPLICATION_DEFAULT_CREDENTIALS === 'true'

  return {
    status: projectConfigured && credentialSourceConfigured ? 'SERVER_READY' : 'NOT_CONFIGURED',
    accessModel: 'SERVER_ONLY',
    projectConfigured,
    credentialSourceConfigured,
    message: projectConfigured && credentialSourceConfigured
      ? 'Firestore is configured for API-only access. Browser reads and writes remain denied by security rules.'
      : 'Firestore persistence is not enabled for this API process. Configure the project ID and a server credential source; browser access remains denied.',
  }
}

export function getFirebaseAdminApp(environment = process.env): App {
  const projectId = environment.FIREBASE_PROJECT_ID?.trim()
  if (!projectId) throw new FirestoreConfigurationError('Firebase project configuration is required for server-side Firebase operations.')

  const existing = getApps()[0]
  if (existing) return existing

  return initializeApp({ credential: applicationDefault(), projectId })
}

export function getFirestoreDatabase(environment = process.env): Firestore {
  const readiness = getFirestoreReadiness(environment)
  if (readiness.status !== 'SERVER_READY') {
    throw new FirestoreConfigurationError('Firestore is not configured for server-side access.')
  }
  return getFirestore(getFirebaseAdminApp(environment))
}
