import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from 'pg'
import { createPool } from '../db.js'
import { createReferral } from './create-referral.js'
import { getOpportunityDetail, transitionPursuit } from '../opportunities/detail-and-pipeline.js'
import { listPursuits } from '../opportunities/list-pursuits.js'
import { advanceProposalLifecycle, createProposal, listProposals } from '../proposals/workspace.js'
import { getClientProfile, listClients } from '../clients/profile.js'
import { getTodayDashboard } from '../dashboard/today.js'
import { completeTask, createTask } from '../tasks/tasks.js'
import { createDiscovery, DuplicateDiscoveryError } from '../discovery/create-discovery.js'
import { createContact } from '../clients/contacts.js'
import { addOpportunityNote } from '../opportunities/notes.js'

const describeWithDatabase = process.env.DATABASE_URL ? describe : describe.skip
const identity = { subject: 'test-referral-owner', email: 'test-referral-owner@example.test' }
let pool: Pool
const created = { referrals: [] as string[], opportunities: [] as string[], pursuits: [] as string[], contacts: [] as string[], clients: [] as string[], sources: [] as string[] }

describeWithDatabase('manual referral persistence', () => {
  beforeAll(() => { pool = createPool() })

  afterAll(async () => {
    if (!pool) return
    await pool.query('DELETE FROM audit_event WHERE actor_id IN (SELECT id FROM app_user WHERE identity_subject = $1)', [identity.subject])
    await pool.query('DELETE FROM activity WHERE opportunity_id = ANY($1::uuid[]) OR client_id = ANY($2::uuid[])', [created.opportunities, created.clients])
    await pool.query('DELETE FROM signed_contract WHERE pursuit_id = ANY($1::uuid[])', [created.pursuits])
    await pool.query('DELETE FROM proposal WHERE pursuit_id = ANY($1::uuid[])', [created.pursuits])
    await pool.query('DELETE FROM stage_transition WHERE pursuit_id = ANY($1::uuid[])', [created.pursuits])
    await pool.query('DELETE FROM task WHERE pursuit_id = ANY($1::uuid[])', [created.pursuits])
    await pool.query('DELETE FROM pursuit WHERE id = ANY($1::uuid[])', [created.pursuits])
    await pool.query('DELETE FROM score_dimension_result WHERE scorecard_id IN (SELECT id FROM scorecard WHERE opportunity_id = ANY($1::uuid[]))', [created.opportunities])
    await pool.query('DELETE FROM scorecard WHERE opportunity_id = ANY($1::uuid[])', [created.opportunities])
    await pool.query('DELETE FROM qualification_result WHERE opportunity_id = ANY($1::uuid[])', [created.opportunities])
    await pool.query('DELETE FROM referral WHERE id = ANY($1::uuid[])', [created.referrals])
    await pool.query('DELETE FROM opportunity WHERE id = ANY($1::uuid[])', [created.opportunities])
    await pool.query('DELETE FROM contact_point WHERE contact_id = ANY($1::uuid[])', [created.contacts])
    await pool.query('DELETE FROM contact WHERE id = ANY($1::uuid[])', [created.contacts])
    await pool.query('DELETE FROM client WHERE id = ANY($1::uuid[])', [created.clients])
    await pool.query('DELETE FROM evidence WHERE source_record_id = ANY($1::uuid[])', [created.sources])
    await pool.query('DELETE FROM source_record WHERE id = ANY($1::uuid[])', [created.sources])
    await pool.query('DELETE FROM account_provisioning WHERE email = $1', [identity.email])
    await pool.query('DELETE FROM app_user WHERE identity_subject = $1', [identity.subject])
    await pool.end()
  })

  it('turns an eligible manual referral into an attributed, qualified pursuit', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    await pool.query(`
      INSERT INTO account_provisioning (email, requested_role)
      VALUES ($1, 'SUPERADMIN')
      ON CONFLICT (email) DO UPDATE SET state = 'PENDING_VERIFICATION', firebase_uid = NULL, activated_at = NULL
    `, [identity.email])
    const result = await createReferral(pool, {
      referrerName: 'Morgan Referrer',
      relationshipStrength: 'TRUSTED',
      introductionStatus: 'INTRODUCED',
      client: { canonicalName: `Integration Client ${suffix}`, countryCode: 'US' },
      contact: { fullName: 'Casey Contact', email: `casey-${suffix}@example.test` },
      opportunity: {
        title: 'Contract platform modernization',
        needSummary: 'A fixed-price milestone delivery engagement.',
        estimatedValue: 30_000,
        valueLowerBound: 20_000,
        capabilitySupported: true,
        milestoneReady: true,
        sourceSufficient: true,
        ratings: { economics: 4, capabilityFit: 5, clientAccess: 5, scopeQuality: 4, timing: 4, riskConfidence: 4 },
        nextAction: 'Thank the referrer and confirm a discovery call.',
      },
    }, identity)

    created.referrals.push(result.referralId)
    created.opportunities.push(result.opportunityId)
    created.clients.push(result.clientId)
    created.sources.push((await pool.query<{ source_record_id: string }>('SELECT source_record_id FROM referral WHERE id = $1', [result.referralId])).rows[0].source_record_id)
    if (result.contactId) created.contacts.push(result.contactId)
    if (result.pursuitId) created.pursuits.push(result.pursuitId)

    expect(result.qualification).toMatchObject({ eligible: true, code: 'QUALIFIED', minimumContractValue: 15_000 })
    expect(result.pursuitId).toBeTruthy()
    expect(result.score.total).toBeGreaterThan(0)
    const persisted = await pool.query<{ status: string; policy_version: number; minimum_contract_value: string }>(`
      SELECT o.status, q.qualification_policy_version AS policy_version, q.minimum_contract_value
      FROM opportunity o JOIN qualification_result q ON q.opportunity_id = o.id
      WHERE o.id = $1
    `, [result.opportunityId])
    expect(persisted.rows[0]).toEqual({ status: 'QUALIFIED', policy_version: 1, minimum_contract_value: '15000.00' })
    const actor = await pool.query<{ role: string }>('SELECT role FROM app_user WHERE identity_subject = $1', [identity.subject])
    expect(actor.rows[0]).toEqual({ role: 'SUPERADMIN' })
    const provisioning = await pool.query<{ state: string; firebase_uid: string }>('SELECT state, firebase_uid FROM account_provisioning WHERE email = $1', [identity.email])
    expect(provisioning.rows[0]).toEqual({ state: 'ACTIVE', firebase_uid: identity.subject })

    const transition = await transitionPursuit(pool, {
      pursuitId: result.pursuitId!, nextStage: 'CONTACT_READY', nextAction: 'Confirm the introduction path with the referrer.', reason: 'Referral details reviewed.',
    }, identity)
    expect(transition).toMatchObject({ previousStage: 'QUALIFIED', currentStage: 'CONTACT_READY' })
    const history = await pool.query<{ from_stage: string | null; to_stage: string }>('SELECT from_stage, to_stage FROM stage_transition WHERE pursuit_id = $1 ORDER BY transitioned_at', [result.pursuitId])
    expect(history.rows).toContainEqual({ from_stage: 'QUALIFIED', to_stage: 'CONTACT_READY' })
    const pipeline = await listPursuits(pool, { stage: 'CONTACT_READY', query: suffix })
    expect(pipeline).toContainEqual(expect.objectContaining({ id: result.pursuitId, opportunityId: result.opportunityId, currentStage: 'CONTACT_READY' }))
    const proposal = await createProposal(pool, {
      pursuitId: result.pursuitId!, clientLegalName: `Integration Client ${suffix}`, currency: 'USD', validityDays: 30,
      milestones: [{ objective: 'Complete the agreed modernization milestone.', deliverables: ['Implementation plan'], acceptanceCriteria: ['Written approval'], internalHours: 12, reserveAmount: 100, thirdPartyCost: 0, clientAmount: 5_000, paymentTrigger: 'Upon written acceptance' }],
    }, identity)
    expect(proposal).toMatchObject({ version: 1, status: 'DRAFT' })
    await expect(advanceProposalLifecycle(pool, proposal.id, 'ACCEPTED', identity)).rejects.toThrow('sent proposal')
    expect(await advanceProposalLifecycle(pool, proposal.id, 'SENT', identity)).toMatchObject({ status: 'SENT' })
    expect(await advanceProposalLifecycle(pool, proposal.id, 'ACCEPTED', identity)).toMatchObject({ status: 'ACCEPTED' })
    expect(await advanceProposalLifecycle(pool, proposal.id, 'CONTRACT_RECORDED', identity)).toMatchObject({ contractRecorded: true })
    const proposals = await listProposals(pool)
    expect(proposals).toContainEqual(expect.objectContaining({ id: proposal.id, pursuitId: result.pursuitId, clientTotal: 5_000, milestoneCount: 1, status: 'ACCEPTED', contractRecorded: true }))
    const clients = await listClients(pool, { query: suffix })
    expect(clients).toContainEqual(expect.objectContaining({ id: result.clientId, opportunityCount: 1 }))
    const profile = await getClientProfile(pool, result.clientId)
    expect(profile.opportunities).toContainEqual(expect.objectContaining({ id: result.opportunityId, currentStage: 'CONTACT_READY' }))
    expect(profile.referrals).toContainEqual(expect.objectContaining({ referrerName: 'Morgan Referrer' }))
    const dashboard = await getTodayDashboard(pool)
    expect(dashboard.metrics.activePursuits).toBeGreaterThan(0)
    const task = await createTask(pool, { pursuitId: result.pursuitId!, title: 'Prepare discovery questions.' }, identity)
    expect(task).toMatchObject({ title: 'Prepare discovery questions.', completedAt: null })
    expect((await getTodayDashboard(pool)).tasks).toContainEqual(expect.objectContaining({ id: task.id, opportunityId: result.opportunityId }))
    expect(await completeTask(pool, task.id, identity)).toEqual(expect.objectContaining({ id: task.id }))
  })

  it('rejects government sources at the database boundary', async () => {
    await expect(pool.query(`INSERT INTO source_record (source_type, provider_key, external_id) VALUES ('GOVERNMENT', 'test-government', $1)`, [`blocked-${Date.now()}`])).rejects.toMatchObject({ code: '23514' })
  })

  it('persists evidence, deduplicates active discoveries, and quarantines staffing work', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const input = {
      source: { sourceType: 'MANUAL' as const, providerKey: 'integration-discovery', externalId: suffix, sourceUrl: 'https://example.test/opportunity', evidenceExcerpt: 'A fixed-price implementation engagement is being evaluated.' },
      client: { canonicalName: `Discovery Client ${suffix}`, countryCode: 'US' },
      opportunity: { title: 'Discovery contract implementation', needSummary: 'A milestone-based fixed-price implementation project.', contractType: 'DIRECT_PRIVATE' as const, estimatedValue: 40_000, valueLowerBound: 30_000, capabilitySupported: true, milestoneReady: true, sourceSufficient: true, ratings: { economics: 4, capabilityFit: 5, clientAccess: 3, scopeQuality: 4, timing: 4, riskConfidence: 4 }, nextAction: 'Review source facts before outreach.' },
    }
    const result = await createDiscovery(pool, input, identity)
    created.opportunities.push(result.opportunityId); created.clients.push(result.clientId); created.sources.push(result.sourceRecordId)
    if (result.pursuitId) created.pursuits.push(result.pursuitId)
    expect(result).toMatchObject({ quarantined: false, qualification: { eligible: true, code: 'QUALIFIED' } })
    expect((await pool.query('SELECT id FROM evidence WHERE id = $1', [result.evidenceId])).rowCount).toBe(1)
    const detail = await getOpportunityDetail(pool, result.opportunityId)
    expect(detail.source).toMatchObject({ type: 'MANUAL', providerKey: 'integration-discovery', evidence: [expect.objectContaining({ excerpt: input.source.evidenceExcerpt, sourceUrl: input.source.sourceUrl })] })
    const contact = await createContact(pool, { clientId: result.clientId, fullName: 'Jordan Decision Maker', roleTitle: 'VP Operations', email: `jordan-${suffix}@example.test`, provenanceNote: 'Public organization profile.' }, identity)
    created.contacts.push(contact.id); created.sources.push(contact.sourceRecordId)
    expect((await getClientProfile(pool, result.clientId)).contacts).toContainEqual(expect.objectContaining({ id: contact.id, verificationStatus: 'UNVERIFIED', email: `jordan-${suffix}@example.test` }))
    await addOpportunityNote(pool, result.opportunityId, 'Human review: confirm jurisdiction before any outreach.', identity)
    expect((await getOpportunityDetail(pool, result.opportunityId)).activities).toContainEqual(expect.objectContaining({ type: 'INTERNAL_NOTE', details: { note: 'Human review: confirm jurisdiction before any outreach.' } }))
    await expect(createDiscovery(pool, { ...input, source: { ...input.source, externalId: `${suffix}-another-source` } }, identity)).rejects.toBeInstanceOf(DuplicateDiscoveryError)
    const staffing = await createDiscovery(pool, {
      ...input,
      source: { ...input.source, externalId: `${suffix}-staffing` },
      client: { canonicalName: `Staffing Client ${suffix}` },
      opportunity: { ...input.opportunity, title: 'Staffing-only engagement', contractType: 'STAFFING', nextAction: null },
    }, identity)
    created.opportunities.push(staffing.opportunityId); created.clients.push(staffing.clientId); created.sources.push(staffing.sourceRecordId)
    expect(staffing).toMatchObject({ pursuitId: null, quarantined: true, qualification: { eligible: false, code: 'STAFFING_EXCLUDED' } })
    expect((await listPursuits(pool, { query: `Staffing Client ${suffix}` })).find((item) => item.opportunityId === staffing.opportunityId)).toBeUndefined()
  })
})
