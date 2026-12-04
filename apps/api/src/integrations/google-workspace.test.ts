import { describe, expect, it } from 'vitest'
import { getGoogleWorkspaceReadiness } from './google-workspace.js'

describe('Google Workspace readiness', () => {
  it('fails closed until a complete server-side OAuth configuration exists', () => {
    expect(getGoogleWorkspaceReadiness({}).gmailInbound).toMatchObject({
      status: 'NOT_CONFIGURED', accessModel: 'READ_ONLY_REVIEW', message: expect.stringContaining('cannot read, send, modify, or delete'),
    })
    expect(getGoogleWorkspaceReadiness({ GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret' }).status).toBe('NOT_CONFIGURED')
  })

  it('reports OAuth configuration without exposing the secret', () => {
    const readiness = getGoogleWorkspaceReadiness({
      GOOGLE_WORKSPACE_CLIENT_ID: 'client-id', GOOGLE_WORKSPACE_CLIENT_SECRET: 'very-secret', GOOGLE_WORKSPACE_REDIRECT_URI: 'https://api.example.com/callback',
    })
    expect(readiness).toMatchObject({ status: 'OAUTH_CONNECTION_REQUIRED', gmailInbound: { status: 'OAUTH_CONNECTION_REQUIRED' } })
    expect(JSON.stringify(readiness)).not.toContain('very-secret')
  })
})
