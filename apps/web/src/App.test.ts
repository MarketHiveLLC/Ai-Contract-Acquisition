import { describe, expect, it } from 'vitest'
import { globalSearchResults } from './App.js'

describe('global search index', () => {
  it('separates matching page and Knowledge Base article suggestions', () => {
    const results = globalSearchResults('proposal')

    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'PAGE', title: 'Proposal Workspace', screen: 'Proposals' }),
      expect.objectContaining({ kind: 'ARTICLE', title: 'Prepare a fixed-price proposal', category: 'Proposals' }),
    ]))
  })
})
