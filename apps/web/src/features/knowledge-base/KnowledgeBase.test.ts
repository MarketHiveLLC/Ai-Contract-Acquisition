import { describe, expect, it } from 'vitest'
import { initialKnowledgeBaseArticles, inlineMarkdownTokens, knowledgeBaseCategories } from './KnowledgeBase.js'

describe('local Knowledge Base seed content', () => {
  it('offers the approved guidance categories', () => {
    expect(knowledgeBaseCategories).toEqual(expect.arrayContaining(['Getting Started', 'Opportunity Discovery', 'Qualification', 'Referrals', 'Client Management', 'Sales Pipeline', 'Proposals', 'AI Tools', 'Integrations', 'Troubleshooting']))
  })

  it('starts with clearly local, publishable guidance rather than fabricated opportunity data', () => {
    expect(initialKnowledgeBaseArticles).toHaveLength(3)
    expect(initialKnowledgeBaseArticles.every((article) => article.status === 'PUBLISHED')).toBe(true)
    expect(initialKnowledgeBaseArticles.every((article) => article.updatedAt === 'Local preview')).toBe(true)
    expect(initialKnowledgeBaseArticles.every((article) => article.content.includes('##'))).toBe(true)
  })

  it('renders Markdown bold markers as semantic bold tokens instead of visible asterisks', () => {
    expect(inlineMarkdownTokens('Use **Save Evidence** before review.')).toEqual([
      { value: 'Use ', bold: false },
      { value: 'Save Evidence', bold: true },
      { value: ' before review.', bold: false },
    ])
  })
})
