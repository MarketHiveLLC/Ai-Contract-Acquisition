import { afterAll, describe, expect, it } from 'vitest'
import { buildApp } from './app.js'

const app = buildApp()
afterAll(() => app.close())

describe('service health', () => {
  it('reports a healthy API without exposing integration credentials', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'ok', service: 'contract-acquisition-api' })
  })

  it('reports Google Agent Search readiness without exposing a server credential', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/integrations' })
    expect(response.statusCode).toBe(200)
    const status = response.json().googleAgentSearch
    expect(status).toMatchObject({ mode: 'CURATED_WEBSITE_SEARCH', projectConfigured: expect.any(Boolean), searchAppConfigured: expect.any(Boolean), serviceCredentialConfigured: expect.any(Boolean) })
    expect(JSON.stringify(status)).not.toContain('GOOGLE_APPLICATION_CREDENTIALS')
  })

  it('reports Freelancer as prepared but disabled without exposing credentials', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/integrations' })
    expect(response.statusCode).toBe(200)
    expect(response.json().freelancer).toMatchObject({ status: expect.stringMatching(/DISABLED|INCOMPLETE/), endpointRegistration: 'COMMENTED_OUT', externalCallsEnabled: false })
  })

  it('does not register Freelancer discovery routes before explicit activation', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/discovery/freelancer/listings' })
    expect(response.statusCode).toBe(404)
  })

  it('reports Firestore readiness without exposing a server credential', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/integrations' })
    expect(response.statusCode).toBe(200)
    const status = response.json().firestore
    expect(status).toMatchObject({ accessModel: 'SERVER_ONLY', projectConfigured: expect.any(Boolean), credentialSourceConfigured: expect.any(Boolean) })
    expect(JSON.stringify(status)).not.toContain('GOOGLE_APPLICATION_CREDENTIALS')
  })

  it('allows the local web client to preflight owner-only settings updates', async () => {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/v1/settings/qualification',
      headers: {
        origin: 'http://127.0.0.1:5173',
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'authorization,content-type',
      },
    })
    expect(response.statusCode).toBe(204)
    expect(response.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173')
    expect(response.headers['access-control-allow-methods']).toContain('PUT')
  })

  it('does not expose qualification settings without owner authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/settings/qualification' })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: 'AUTHENTICATION_REQUIRED' })
  })

  it('does not expose discovery-source controls without owner authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/settings/discovery' })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: 'AUTHENTICATION_REQUIRED' })
  })

  it('does not expose search-profile mutations, AI suggestions, profile searches, or queue saves without owner authentication', async () => {
    const profile = await app.inject({ method: 'GET', url: '/v1/settings/search-profile' })
    const reset = await app.inject({ method: 'POST', url: '/v1/settings/search-profile/reset', payload: { confirmed: true } })
    const suggestions = await app.inject({ method: 'POST', url: '/v1/settings/search-profile/ai-suggestions', payload: { confirmed: true } })
    const profileSearch = await app.inject({ method: 'POST', url: '/v1/discovery/google-agent-search/profile-preview', payload: { confirmed: true, termIds: ['00000000-0000-4000-8000-000000000001'] } })
    const queueSave = await app.inject({ method: 'POST', url: '/v1/discovery/google-agent-search/save', payload: { confirmed: true, result: { id: 'result-1', title: 'Private software project', url: 'https://example.com/private-project' } } })
    const queueRemoval = await app.inject({ method: 'DELETE', url: '/v1/opportunities/00000000-0000-4000-8000-000000000001', payload: { confirmed: true } })
    expect(profile.statusCode).toBe(401)
    expect(reset.statusCode).toBe(401)
    expect(suggestions.statusCode).toBe(401)
    expect(profileSearch.statusCode).toBe(401)
    expect(queueSave.statusCode).toBe(401)
    expect(queueRemoval.statusCode).toBe(401)
  })

  it('fails closed when authentication is not configured', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/settings/qualification',
      headers: { authorization: 'Bearer not-a-real-token' },
    })
    expect(response.statusCode).toBe(503)
    expect(response.json()).toEqual({ error: 'AUTHENTICATION_UNAVAILABLE' })
  })

  it('does not expose the opportunity queue without owner authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/opportunities' })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ error: 'AUTHENTICATION_REQUIRED' })
  })
})
