import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAuth, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const isFirebaseConfigured = Object.values(config).every(Boolean)

function auth() {
  if (!isFirebaseConfigured) throw new Error('Firebase sign-in has not been configured for this environment.')
  const app = getApps().length ? getApp() : initializeApp(config)
  return getAuth(app)
}

export function observeAuth(listener: (user: User | null) => void) { return onAuthStateChanged(auth(), listener) }
export async function signIn(email: string, password: string) { return signInWithEmailAndPassword(auth(), email, password) }
export async function requestPasswordReset(email: string) { return sendPasswordResetEmail(auth(), email) }
export async function requestEmailVerification(user: User) { return sendEmailVerification(user) }
export async function signOutUser() { return signOut(auth()) }
