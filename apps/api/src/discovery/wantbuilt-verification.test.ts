import { describe, expect, it } from 'vitest'
import { verifyWantBuiltRequest } from './wantbuilt-verification.js'

const url = 'https://wantbuilt.com/en/requests/example-123'
const open = '<div class="pill-row detail-pills"><span>Open for applications</span><span>Community post</span></div><aside><div class="requester-card"><small>Posted by</small><strong>Jane Example</strong></div></aside>'

describe('WantBuilt request verification', () => {
  it('requires an open community post with a requester', () => {
    expect(verifyWantBuiltRequest(url, open)).toEqual({ verified: true, requester: 'Jane Example' })
    expect(verifyWantBuiltRequest(url, open.replace('Jane Example', 'Unknown')).verified).toBe(false)
    expect(verifyWantBuiltRequest(url, open.replace('Open for applications', 'Example brief')).verified).toBe(false)
  })

  it('does not trust a requester or status inside serialized scripts, redirects or other origins', () => {
    expect(verifyWantBuiltRequest(url, `<script>${open}</script>`).verified).toBe(false)
    expect(verifyWantBuiltRequest('https://wantbuilt.com.evil.example/en/requests/example-123', open).verified).toBe(false)
    expect(verifyWantBuiltRequest('https://wantbuilt.com/en/requests', open).verified).toBe(false)
  })
})
