import { describe, expect, it } from 'vitest'
import { AbacusAiConfigurationError, generateKnowledgeBaseDraft, getAbacusAiReadiness, suggestSearchTerms } from './abacus-ai.js'

const profile = { id: 'profile-1', version: 1, effectiveAt: null, terms: [{ id: 'term-1', term: 'AI automation implementation', category: 'AI_AUTOMATION' as const, active: true }] }

describe('Abacus.AI search-term suggestions', () => {
  it('fails closed until both a key and explicit workflow activation are configured', async () => {
    expect(getAbacusAiReadiness({}).status).toBe('NOT_CONFIGURED')
    await expect(suggestSearchTerms({ profile, focus: null }, { environment: {} })).rejects.toBeInstanceOf(AbacusAiConfigurationError)
  })

  it('validates structured suggestions and removes existing or duplicate terms', async () => {
    const response = new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ suggestions: [
      { term: 'AI automation implementation', category: 'AI_AUTOMATION', rationale: 'Already configured and must be removed.' },
      { term: 'Fixed-price AI workflow modernization project', category: 'AI_AUTOMATION', rationale: 'Combines the approved AI and modernization search focus.' },
      { term: 'Fixed-price AI workflow modernization project', category: 'AI_AUTOMATION', rationale: 'Duplicate and must be removed.' },
    ] }) } }] }), { status: 200 })
    const result = await suggestSearchTerms({ profile, focus: 'healthcare operations' }, {
      environment: { ABACUS_ROUTE_LLM_API_KEY: 'test-key', ABACUS_SEARCH_TERM_SUGGESTIONS_ENABLED: 'true' },
      fetch: async () => response,
    })
    expect(result.suggestions).toEqual([{ term: 'Fixed-price AI workflow modernization project', category: 'AI_AUTOMATION', rationale: 'Combines the approved AI and modernization search focus.' }])
  })

  it('generates a validated Knowledge Base draft only when its separate workflow is enabled', async () => {
    await expect(generateKnowledgeBaseDraft({ topic: 'Reviewing a new opportunity', category: 'Opportunity Discovery', audience: 'Internal users', instructions: null }, {
      environment: { ABACUS_ROUTE_LLM_API_KEY: 'test-key' },
    })).rejects.toBeInstanceOf(AbacusAiConfigurationError)

    const response = new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      title: 'Review a new opportunity',
      description: 'Use captured evidence and a human review before moving a private-sector opportunity forward.',
      tags: ['opportunity review', 'evidence'],
      outline: ['Review the source evidence', 'Record unknown information', 'Choose a human next step'],
      content: '## Summary\n\nReview the captured source evidence before progressing an opportunity.\n\n## Step-by-step instructions\n\n1. Open the opportunity.\n2. Review the evidence.\n3. Record the next action.\n\n## Troubleshooting\n\nKeep unknown facts clearly marked.\n\n## Related guidance\n\nUse qualification after sufficient evidence is available.',
    }) } }] }), { status: 200 })
    const result = await generateKnowledgeBaseDraft({ topic: 'Reviewing a new opportunity', category: 'Opportunity Discovery', audience: 'Internal users', instructions: 'Make it concise.' }, {
      environment: { ABACUS_ROUTE_LLM_API_KEY: 'test-key', ABACUS_KNOWLEDGE_BASE_WRITER_ENABLED: 'true' },
      fetch: async () => response,
    })

    expect(result.workflowVersion).toBe('knowledge-base-draft.v1')
    expect(result.title).toBe('Review a new opportunity')
    expect(getAbacusAiReadiness({ ABACUS_ROUTE_LLM_API_KEY: 'test-key', ABACUS_KNOWLEDGE_BASE_WRITER_ENABLED: 'true' }).knowledgeBaseWriter.status).toBe('READY_FOR_SUPERADMIN_DRAFTING')
  })
})
