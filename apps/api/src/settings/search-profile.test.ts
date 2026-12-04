import { describe, expect, it } from 'vitest'
import { createDefaultSearchTerms, defaultSearchTerms, searchTermCategories } from './search-profile.js'

describe('default search profile', () => {
  it('contains the approved private-sector discovery terms as active, unique entries', () => {
    expect(defaultSearchTerms).toHaveLength(24)
    expect(defaultSearchTerms.every((term) => term.active)).toBe(true)
    expect(defaultSearchTerms.every((term) => searchTermCategories.includes(term.category))).toBe(true)
    expect(new Set(defaultSearchTerms.map((term) => term.term.toLocaleLowerCase())).size).toBe(defaultSearchTerms.length)
  })

  it('restores fresh identifiers without changing the approved default phrases', () => {
    const first = createDefaultSearchTerms()
    const second = createDefaultSearchTerms()
    expect(first.map(({ id: _id, ...term }) => term)).toEqual(defaultSearchTerms)
    expect(second.map(({ id: _id, ...term }) => term)).toEqual(defaultSearchTerms)
    expect(first.map((term) => term.id)).not.toEqual(second.map((term) => term.id))
  })
})
