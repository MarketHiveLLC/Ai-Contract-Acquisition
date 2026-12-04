import type { FastifyReply, FastifyRequest } from 'fastify'
import { verifyFirebaseIdToken, type VerifiedIdentity } from './firebase.js'

declare module 'fastify' {
  interface FastifyRequest {
    identity?: VerifiedIdentity
  }
}

export async function requireVerifiedOwner(request: FastifyRequest, reply: FastifyReply) {
  const authorization = request.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return reply.code(401).send({ error: 'AUTHENTICATION_REQUIRED' })

  try {
    const identity = await verifyFirebaseIdToken(authorization.slice('Bearer '.length))
    const ownerEmail = process.env.APP_OWNER_EMAIL?.trim().toLowerCase()
    if (!identity.emailVerified || !ownerEmail || identity.email.toLowerCase() !== ownerEmail) {
      return reply.code(403).send({ error: 'OWNER_ACCESS_REQUIRED' })
    }
    request.identity = identity
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Authentication failed.'
    if (message.includes('not configured')) return reply.code(503).send({ error: 'AUTHENTICATION_UNAVAILABLE' })
    return reply.code(401).send({ error: 'INVALID_AUTHENTICATION' })
  }
}

/**
 * Destructive queue removal is reserved for the configured SUPERADMIN role.
 * In V1 the configured owner is the initial superadmin; deployments may add
 * comma-separated additional superadmin emails without broadening owner-only
 * permissions on other routes.
 */
export function configuredSuperadminEmails(environment = process.env) {
  const configured = environment.APP_SUPERADMIN_EMAILS?.trim() || environment.APP_OWNER_EMAIL?.trim() || ''
  return new Set(configured.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))
}

export async function requireVerifiedSuperadmin(request: FastifyRequest, reply: FastifyReply) {
  const authorization = request.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return reply.code(401).send({ error: 'AUTHENTICATION_REQUIRED' })

  try {
    const identity = await verifyFirebaseIdToken(authorization.slice('Bearer '.length))
    if (!identity.emailVerified || !configuredSuperadminEmails().has(identity.email.toLowerCase())) {
      return reply.code(403).send({ error: 'SUPERADMIN_ACCESS_REQUIRED' })
    }
    request.identity = identity
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Authentication failed.'
    if (message.includes('not configured')) return reply.code(503).send({ error: 'AUTHENTICATION_UNAVAILABLE' })
    return reply.code(401).send({ error: 'INVALID_AUTHENTICATION' })
  }
}
