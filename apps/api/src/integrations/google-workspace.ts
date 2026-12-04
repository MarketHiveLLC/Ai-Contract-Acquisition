export type GoogleWorkspaceReadiness = {
  status: 'NOT_CONFIGURED' | 'OAUTH_CONNECTION_REQUIRED'
  gmailInbound: {
    status: 'NOT_CONFIGURED' | 'OAUTH_CONNECTION_REQUIRED'
    accessModel: 'READ_ONLY_REVIEW'
    message: string
  }
  message: string
}

function configured(value: string | undefined) {
  return Boolean(value?.trim())
}

/**
 * This is intentionally a configuration/readiness boundary, not a Gmail
 * client. The application must not read a mailbox until the owner has created
 * a Google OAuth consent configuration, supplied a server-side redirect URI,
 * and explicitly connected an account. When implemented, the only initial
 * Gmail scope will be read-only inbound review; sending or modifying messages
 * is out of scope for this connector.
 */
export function getGoogleWorkspaceReadiness(environment = process.env): GoogleWorkspaceReadiness {
  const clientConfigured = configured(environment.GOOGLE_WORKSPACE_CLIENT_ID ?? environment.GOOGLE_CLIENT_ID)
    && configured(environment.GOOGLE_WORKSPACE_CLIENT_SECRET ?? environment.GOOGLE_CLIENT_SECRET)
    && configured(environment.GOOGLE_WORKSPACE_REDIRECT_URI)
  const gmailInbound = {
    status: clientConfigured ? 'OAUTH_CONNECTION_REQUIRED' as const : 'NOT_CONFIGURED' as const,
    accessModel: 'READ_ONLY_REVIEW' as const,
    message: clientConfigured
      ? 'The server-side OAuth client is configured. A separate owner authorization and encrypted token store are still required before Gmail can be read.'
      : 'Configure a server-side Google OAuth client, secret, and callback URL before connecting Gmail. The application cannot read, send, modify, or delete email.',
  }
  return {
    status: gmailInbound.status,
    gmailInbound,
    message: gmailInbound.message,
  }
}
