import { describe, expect, it } from 'vitest'
import { sourceTemplates } from './discovery-source-templates.js'

describe('discovery source templates', () => {
  it('offers governed starting points for manual, account, and disabled official-API sources', () => {
    expect(sourceTemplates.map((template) => template.label)).toEqual(['DeveloperBay', 'WantBuilt', 'RightFirms', 'Catalant', 'Legate', 'Freelancer (pending)', 'LinkedIn (manual only)', 'SAP Ariba Discovery', 'Coupa Supplier Portal', 'Anglo American via Ariba'])
    expect(sourceTemplates.map((template) => template.create().accessMethod)).toEqual(['MANUAL_REVIEW', 'MANUAL_REVIEW', 'MANUAL_REVIEW', 'AUTHORIZED_ACCOUNT', 'AUTHORIZED_ACCOUNT', 'OFFICIAL_API', 'MANUAL_REVIEW', 'AUTHORIZED_ACCOUNT', 'AUTHORIZED_ACCOUNT', 'AUTHORIZED_ACCOUNT'])
    expect(sourceTemplates.filter((template) => ['WantBuilt', 'RightFirms'].includes(template.label)).every((template) => template.create().state === 'MANUAL_ONLY')).toBe(true)
    expect(sourceTemplates.find((template) => template.label === 'Freelancer (pending)')?.create().state).toBe('DISABLED')
    expect(sourceTemplates.find((template) => template.label === 'LinkedIn (manual only)')?.create()).toMatchObject({ accessMethod: 'MANUAL_REVIEW', state: 'MANUAL_ONLY' })
    expect(sourceTemplates.filter((template) => ['SAP Ariba Discovery', 'Coupa Supplier Portal', 'Anglo American via Ariba'].includes(template.label)).every((template) => template.create().state === 'MANUAL_ONLY')).toBe(true)
  })

  it('does not offer an excluded marketplace', () => {
    expect(JSON.stringify(sourceTemplates).toLowerCase()).not.toContain('upwork')
  })
})
