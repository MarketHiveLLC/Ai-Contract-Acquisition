import { describe, expect, it } from 'vitest'
import { configuredSuperadminEmails } from './require-auth.js'

describe('superadmin authorization configuration', () => {
  it('uses the V1 owner as the superadmin fallback', () => {
    expect(configuredSuperadminEmails({ APP_OWNER_EMAIL: 'Owner@Example.test' })).toEqual(new Set(['owner@example.test']))
  })

  it('uses an explicit, normalized superadmin allowlist when configured', () => {
    expect(configuredSuperadminEmails({ APP_OWNER_EMAIL: 'owner@example.test', APP_SUPERADMIN_EMAILS: 'Admin@One.test, admin.two@EXAMPLE.test ' }))
      .toEqual(new Set(['admin@one.test', 'admin.two@example.test']))
  })
})
