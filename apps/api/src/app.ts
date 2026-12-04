import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import Fastify from 'fastify'
import { z } from 'zod'
import { requireVerifiedOwner, requireVerifiedSuperadmin } from './auth/require-auth.js'
import { createPool } from './db.js'
import { createReferral, ReferralIntakeError } from './referrals/create-referral.js'
import { createDiscovery, DiscoveryIntakeError, DuplicateDiscoveryError } from './discovery/create-discovery.js'
import { discoveryFromGoogleAgentSearchCandidate } from './discovery/google-agent-search-save.js'
import { fetchAndVerifyWantBuiltRequest } from './discovery/wantbuilt-verification.js'
import { isSavedOpportunitySource } from './discovery/saved-opportunity-index.js'
import { listOpportunities, listSavedOpportunitySourceUrls, opportunityStatuses, opportunityTypes } from './opportunities/list-opportunities.js'
import { approveOpportunity, getOpportunityDetail, OpportunityApprovalError, OpportunityNotFoundError, OpportunityRemovalError, OpportunityReviewError, PipelineTransitionError, removeOpportunityFromQueue, setOpportunityReviewState, transitionPursuit } from './opportunities/detail-and-pipeline.js'
import { OpportunityResearchError, requalifyOpportunity } from './opportunities/research.js'
import { addOpportunityNote, OpportunityNoteError } from './opportunities/notes.js'
import { pursuitStages } from './domain/pursuit.js'
import { listPursuits } from './opportunities/list-pursuits.js'
import { advanceProposalLifecycle, createProposal, listProposals, ProposalWorkspaceError } from './proposals/workspace.js'
import { ClientNotFoundError, getClientProfile, listClients } from './clients/profile.js'
import { ContactWorkflowError, createContact, verifyContact } from './clients/contacts.js'
import { getTodayDashboard } from './dashboard/today.js'
import { completeTask, createResearchTask, createTask, TaskWorkflowError } from './tasks/tasks.js'
import { getActiveQualificationPolicy, setMinimumContractValue } from './settings/qualification-policy.js'
import { discoveryAccessMethods, discoverySourceCategories, discoverySourceStates, getActiveDiscoveryPolicy, isManualResearchOnlyDiscoverySource, isProhibitedDiscoverySource, setDiscoveryPolicy, type DiscoverySourcePlan } from './settings/discovery-policy.js'
import { createDefaultSearchTerms, getActiveSearchProfile, searchTermCategories, setSearchProfile } from './settings/search-profile.js'
import { getGoogleAgentSearchReadiness, GoogleAgentSearchConfigurationError, GoogleAgentSearchProviderError, limitGoogleAgentSearchPreview, previewGoogleAgentSearch } from './integrations/google-agent-search.js'
import { AbacusAiConfigurationError, AbacusAiProviderError, generateKnowledgeBaseDraft, getAbacusAiReadiness, knowledgeBaseCategories, suggestSearchTerms } from './integrations/abacus-ai.js'
import { getGoogleWorkspaceReadiness } from './integrations/google-workspace.js'
import { getOrganizationVerificationReadiness } from './integrations/organization-verification.js'
import { getFreelancerIntegrationReadiness } from './integrations/freelancer.js'
import { getFirestoreDatabase, getFirestoreReadiness, FirestoreConfigurationError } from './storage/firestore.js'
import { reserveSearchQueries, SearchBudgetError } from './storage/firestore-search-budget.js'
import { getPersistenceBackend, PersistenceConfigurationError } from './storage/backend.js'
import { getFirestoreActiveQualificationPolicy, setFirestoreMinimumContractValue } from './storage/firestore-policy.js'
import { getFirestoreActiveDiscoveryPolicy, setFirestoreDiscoveryPolicy } from './storage/firestore-discovery-policy.js'
import { finishFirestoreSearchSuggestionExecution, getFirestoreActiveSearchProfile, setFirestoreSearchProfile, startFirestoreSearchSuggestionExecution } from './storage/firestore-search-profile.js'
import { createFirestoreDiscovery, createFirestoreReferral, FirestoreDuplicateDiscoveryError, FirestoreIntakeError } from './storage/firestore-intake.js'
import { getFirestoreClientProfile, getFirestoreOpportunityDetail, getFirestoreTodayDashboard, listFirestoreClients, listFirestoreOpportunities, listFirestorePursuits, listFirestoreSavedOpportunitySourceUrls } from './storage/firestore-reads.js'
import { addFirestoreOpportunityNote, approveFirestoreOpportunity, completeFirestoreTask, createFirestoreContact, createFirestoreResearchTask, createFirestoreTask, FirestoreContactWorkflowError, FirestoreOpportunityApprovalError, FirestoreOpportunityNotFoundError, FirestoreOpportunityNoteError, FirestoreOpportunityRemovalError, FirestoreOpportunityResearchError, FirestoreOpportunityReviewError, FirestorePipelineTransitionError, FirestoreTaskWorkflowError, removeFirestoreOpportunityFromQueue, requalifyFirestoreOpportunity, setFirestoreOpportunityReviewState, transitionFirestorePursuit, verifyFirestoreContact } from './storage/firestore-workflows.js'
import { advanceFirestoreProposalLifecycle, createFirestoreProposal, FirestoreProposalWorkspaceError, listFirestoreProposals } from './storage/firestore-proposals.js'

const rating = z.number().finite().min(0).max(5)

function allowedWebOrigins(environment = process.env) {
  const configured = environment.WEB_ORIGINS ?? environment.WEB_ORIGIN ?? 'http://127.0.0.1:5173'
  return configured.split(',').map((origin) => origin.trim()).filter(Boolean)
}

const referralIntakeSchema = z.object({
  referrerName: z.string().trim().min(1).max(200),
  referrerOrganization: z.string().trim().max(200).nullable().optional(),
  relationshipStrength: z.enum(['WEAK', 'MODERATE', 'STRONG', 'TRUSTED']),
  relationshipNotes: z.string().trim().max(5_000).nullable().optional(),
  introductionStatus: z.enum(['INTRODUCTION_REQUESTED', 'INTRODUCED', 'DIRECT_CONTACT_AUTHORIZED', 'NOT_REQUESTED']),
  directContactAuthorizedBy: z.string().trim().min(1).max(200).nullable().optional(),
  client: z.object({
    canonicalName: z.string().trim().min(1).max(200),
    legalName: z.string().trim().max(250).nullable().optional(),
    website: z.string().trim().url().max(2_048).nullable().optional(),
    countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional(),
    industry: z.string().trim().max(120).nullable().optional(),
  }),
  contact: z.object({
    fullName: z.string().trim().min(1).max(200),
    roleTitle: z.string().trim().max(200).nullable().optional(),
    email: z.string().trim().email().max(320).nullable().optional(),
    phone: z.string().trim().max(50).nullable().optional(),
    countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional(),
  }).nullable().optional(),
  opportunity: z.object({
    title: z.string().trim().min(1).max(300),
    needSummary: z.string().trim().min(1).max(10_000),
    estimatedValue: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(),
    valueLowerBound: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(),
    jurisdiction: z.string().trim().max(120).nullable().optional(),
    capabilitySupported: z.boolean(),
    milestoneReady: z.boolean(),
    sourceSufficient: z.boolean(),
    ratings: z.object({
      economics: rating,
      capabilityFit: rating,
      clientAccess: rating,
      scopeQuality: rating,
      timing: rating,
      riskConfidence: rating,
    }),
    nextAction: z.string().trim().max(500).nullable().optional(),
    nextActionDueAt: z.string().datetime({ offset: true }).nullable().optional(),
  }),
}).superRefine((value, context) => {
  if (value.introductionStatus === 'DIRECT_CONTACT_AUTHORIZED' && !value.directContactAuthorizedBy) {
    context.addIssue({ code: 'custom', path: ['directContactAuthorizedBy'], message: 'Name the person who authorized direct contact.' })
  }
})

const discoveryIntakeSchema = z.object({
  source: z.object({
    sourceType: z.enum(['MANUAL', 'FILE_IMPORT', 'CONNECTOR', 'MARKETPLACE', 'RFP', 'EMAIL']),
    providerKey: z.string().trim().max(200).nullable().optional(), externalId: z.string().trim().max(500).nullable().optional(),
    sourceUrl: z.string().trim().url().max(2_048).nullable().optional(), evidenceExcerpt: z.string().trim().min(1).max(10_000),
  }),
  client: z.object({ canonicalName: z.string().trim().min(1).max(200), legalName: z.string().trim().max(250).nullable().optional(), website: z.string().trim().url().max(2_048).nullable().optional(), countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional(), industry: z.string().trim().max(120).nullable().optional() }),
  opportunity: z.object({
    title: z.string().trim().min(1).max(300), needSummary: z.string().trim().min(1).max(10_000), contractType: z.enum([...opportunityTypes, 'STAFFING']),
    estimatedValue: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(), valueLowerBound: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(), jurisdiction: z.string().trim().max(120).nullable().optional(),
    capabilitySupported: z.boolean(), milestoneReady: z.boolean(), sourceSufficient: z.boolean(), ratings: z.object({ economics: rating, capabilityFit: rating, clientAccess: rating, scopeQuality: rating, timing: rating, riskConfidence: rating }),
    nextAction: z.string().trim().max(500).nullable().optional(), nextActionDueAt: z.string().datetime({ offset: true }).nullable().optional(),
  }),
}).superRefine((value, context) => {
  if (isProhibitedDiscoverySource(value.source.sourceUrl) || isProhibitedDiscoverySource(value.source.providerKey)) {
    context.addIssue({ code: 'custom', path: ['source'], message: 'Upwork is not an approved discovery source for this application.' })
  }
})

const opportunityResearchSchema = z.object({
  evidenceExcerpt: z.string().trim().min(1).max(10_000),
  sourceUrl: z.string().trim().url().max(2_048).nullable().optional(),
  estimatedValue: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(),
  valueLowerBound: z.number().finite().min(0).max(999_999_999_999.99).nullable().optional(),
  jurisdiction: z.string().trim().max(120).nullable().optional(),
  capabilitySupported: z.boolean(), milestoneReady: z.boolean(), sourceSufficient: z.boolean(),
  ratings: z.object({ economics: rating, capabilityFit: rating, clientAccess: rating, scopeQuality: rating, timing: rating, riskConfidence: rating }),
  nextAction: z.string().trim().max(500).nullable().optional(),
})

const discoverySourcePlanSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(200),
  urlPattern: z.string().trim().url().max(2_048).refine((value) => new URL(value).protocol === 'https:', 'Use an HTTPS source pattern.'),
  category: z.enum(discoverySourceCategories),
  accessMethod: z.enum(discoveryAccessMethods),
  termsUrl: z.string().trim().url().max(2_048).nullable(),
  notes: z.string().trim().max(2_000).nullable(),
  monthlyCostCeilingUsd: z.number().finite().min(0).max(999_999_999_999.99).nullable(),
  state: z.enum(discoverySourceStates),
})

const discoveryPolicySchema = z.object({
  intendedCadence: z.literal('TWICE_DAILY'),
  monthlyCostCeilingUsd: z.number().finite().min(0).max(999_999_999_999.99).nullable(),
  sources: z.array(discoverySourcePlanSchema).max(50),
}).superRefine((value, context) => {
  const sourcePatterns = new Set<string>()
  value.sources.forEach((source, index) => {
    const key = source.urlPattern.toLowerCase()
    if (sourcePatterns.has(key)) context.addIssue({ code: 'custom', path: ['sources', index, 'urlPattern'], message: 'Each source pattern can be recorded only once.' })
    sourcePatterns.add(key)
    if (isProhibitedDiscoverySource(source.urlPattern)) {
      context.addIssue({ code: 'custom', path: ['sources', index, 'urlPattern'], message: 'Upwork is not an approved discovery source for this application.' })
    }
    if (source.state === 'APPROVED_FOR_PREVIEW' && (!source.termsUrl || source.monthlyCostCeilingUsd === null)) {
      context.addIssue({ code: 'custom', path: ['sources', index], message: 'An approved preview source requires a terms URL and a per-source monthly cost ceiling.' })
    }
    if (source.state === 'APPROVED_FOR_PREVIEW' && source.accessMethod !== 'GOOGLE_AGENT_SEARCH') {
      context.addIssue({ code: 'custom', path: ['sources', index, 'accessMethod'], message: 'Only Google Agent Search sources can be approved for preview. Account and API sources remain manual until their connector is authorized.' })
    }
    if (isManualResearchOnlyDiscoverySource(source.urlPattern)) {
      if (source.accessMethod !== 'MANUAL_REVIEW') {
        context.addIssue({ code: 'custom', path: ['sources', index, 'accessMethod'], message: 'LinkedIn is manual research only. Automated search, API, browser automation, and scraping are not permitted.' })
      }
      if (source.state !== 'MANUAL_ONLY') {
        context.addIssue({ code: 'custom', path: ['sources', index, 'state'], message: 'LinkedIn must remain manual-only. It cannot be approved for preview or scheduled discovery.' })
      }
    }
  })
})

const searchTermSchema = z.object({
  id: z.uuid(),
  term: z.string().trim().min(2).max(120),
  category: z.enum(searchTermCategories),
  active: z.boolean(),
})

const searchProfileSchema = z.object({ terms: z.array(searchTermSchema).max(100) }).superRefine((value, context) => {
  const terms = new Set<string>()
  value.terms.forEach((term, index) => {
    const key = term.term.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
    if (terms.has(key)) context.addIssue({ code: 'custom', path: ['terms', index, 'term'], message: 'Each search term can be recorded only once.' })
    terms.add(key)
  })
})

const searchSuggestionSchema = z.object({
  focus: z.string().trim().min(2).max(240).nullable().optional(),
  confirmed: z.literal(true),
})
const knowledgeBaseDraftSchema = z.object({
  topic: z.string().trim().min(3).max(500),
  category: z.enum(knowledgeBaseCategories),
  audience: z.string().trim().min(2).max(120),
  instructions: z.string().trim().max(1_000).nullable().optional(),
  confirmed: z.literal(true),
})
const searchProfileResetSchema = z.object({ confirmed: z.literal(true) })
const searchProfilePreviewSchema = z.object({ termIds: z.array(z.uuid()).min(1).max(5), confirmed: z.literal(true) })
const googleAgentSearchSaveSchema = z.object({
  confirmed: z.literal(true),
  result: z.object({
    id: z.string().trim().min(1).max(500),
    title: z.string().trim().min(1).max(300),
    url: z.string().trim().url().max(2_048),
    snippet: z.string().trim().max(2_000).nullable().optional(),
    matchedTerms: z.array(z.string().trim().min(1).max(500)).max(24).optional(),
  }),
})

function sourceForGoogleResult(url: string, sources: DiscoverySourcePlan[]): DiscoverySourcePlan | null {
  try {
    const candidate = new URL(url)
    return sources.find((source) => {
      const pattern = new URL(source.urlPattern)
      if (candidate.origin !== pattern.origin) return false
      const prefix = pattern.pathname.endsWith('/') ? pattern.pathname : `${pattern.pathname}/`
      return candidate.pathname === pattern.pathname || candidate.pathname.startsWith(prefix)
    }) ?? null
  } catch { return null }
}

function suppressSavedGoogleCandidates<T extends { url: string }>(results: T[], savedSourceUrls: ReadonlySet<string>) {
  let suppressedExistingCount = 0
  const newResults = results.filter((result) => {
    if (!isSavedOpportunitySource(savedSourceUrls, result.url)) return true
    suppressedExistingCount += 1
    return false
  })
  return { newResults, suppressedExistingCount }
}

export function buildApp() {
  const app = Fastify({ logger: true })
  let database: ReturnType<typeof createPool> | undefined
  const getDatabase = () => (database ??= createPool())
  let firestore: ReturnType<typeof getFirestoreDatabase> | undefined
  const useFirestore = () => getPersistenceBackend() === 'firestore'
  const getFirestore = () => (firestore ??= getFirestoreDatabase())
  const savedQueueSourceUrls = () => useFirestore()
    ? listFirestoreSavedOpportunitySourceUrls(getFirestore())
    : listSavedOpportunitySourceUrls(getDatabase())
  const reserveDiscoverySearch = async (queryCount: number, configuredCeiling: number | null) => {
    if (!useFirestore() || configuredCeiling === null) throw new SearchBudgetError('A verified Firestore search budget and monthly ceiling are required.')
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(new Date())
    return reserveSearchQueries(getFirestore(), { month, queryCount, costMicrosPerQuery: 4_000, hardLimitMicros: Math.floor(Math.min(configuredCeiling, 10) * 1_000_000) })
  }

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof SearchBudgetError) return reply.code(429).send({ error: 'SEARCH_BUDGET_UNAVAILABLE', message: error.message })
    if (error instanceof PersistenceConfigurationError || error instanceof FirestoreConfigurationError) {
      return reply.code(503).send({ error: 'PERSISTENCE_UNAVAILABLE', message: error.message })
    }
    return reply.send(error)
  })

  app.register(helmet, { contentSecurityPolicy: false })
  app.register(cors, {
    origin: allowedWebOrigins(),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type'],
  })

  app.get('/health', async () => ({ status: 'ok', service: 'contract-acquisition-api' }))
  app.get('/v1/integrations', async () => ({
    persistence: { configuredBackend: getPersistenceBackend(), firestoreEnabled: getPersistenceBackend() === 'firestore' },
    firestore: getFirestoreReadiness(),
    googleAgentSearch: getGoogleAgentSearchReadiness(),
    googleWorkspace: getGoogleWorkspaceReadiness(),
    organizationVerification: getOrganizationVerificationReadiness(),
    freelancer: getFreelancerIntegrationReadiness(),
    abacusAi: getAbacusAiReadiness(),
  }))

  /*
   * FUTURE ACTIVATION ONLY — do not uncomment until the owner explicitly
   * authorizes the approved Freelancer app, Cloud Run secret bindings, and
   * source-specific costs. The registrar exposes owner-only GET previews; it
   * does not create opportunities or perform any platform write.
   *
   * import { registerFreelancerDiscoveryRoutes } from './integrations/freelancer.js'
   * registerFreelancerDiscoveryRoutes(app, {
   *   getMinimumEligibleValue: async () => (useFirestore()
   *     ? (await getFirestoreActiveQualificationPolicy(getFirestore())).minimumContractValue
   *     : (await getActiveQualificationPolicy(getDatabase())).minimumContractValue),
   * })
   */

  app.post('/v1/discovery/google-agent-search/preview', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ query: z.string().trim().min(2).max(500), pageSize: z.number().int().min(1).max(25).optional() }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_SEARCH_QUERY', details: parsed.error.flatten() })
    const policy = useFirestore() ? await getFirestoreActiveDiscoveryPolicy(getFirestore()) : await getActiveDiscoveryPolicy(getDatabase())
    const approvedSources = policy.sources
      .filter((source) => source.state === 'APPROVED_FOR_PREVIEW' && source.accessMethod === 'GOOGLE_AGENT_SEARCH')
    const approvedPatterns = approvedSources.map((source) => source.urlPattern)
    if (!approvedPatterns.length) {
      return reply.code(409).send({ error: 'DISCOVERY_SOURCE_APPROVAL_REQUIRED', message: 'Record at least one approved Google Agent Search source with terms and a cost ceiling before previewing external results.' })
    }
    await reserveDiscoverySearch(1, policy.monthlyCostCeilingUsd)
    try {
      const [searchPreview, savedSourceUrls] = await Promise.all([
        previewGoogleAgentSearch(parsed.data),
        savedQueueSourceUrls(),
      ])
      const limited = limitGoogleAgentSearchPreview(searchPreview, approvedPatterns)
      const filtered = suppressSavedGoogleCandidates(limited.results, savedSourceUrls)
      return { preview: { ...limited, results: filtered.newResults, suppressedExistingCount: filtered.suppressedExistingCount } }
    }
    catch (error) {
      if (error instanceof GoogleAgentSearchConfigurationError) return reply.code(503).send({ error: 'GOOGLE_AGENT_SEARCH_NOT_CONFIGURED', message: error.message })
      if (error instanceof GoogleAgentSearchProviderError) return reply.code(502).send({ error: 'GOOGLE_AGENT_SEARCH_UNAVAILABLE', message: error.message })
      throw error
    }
  })

  app.post('/v1/discovery/google-agent-search/profile-preview', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = searchProfilePreviewSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'EXPLICIT_PROFILE_SEARCH_CONFIRMATION_REQUIRED', details: parsed.error.flatten() })
    const policy = useFirestore() ? await getFirestoreActiveDiscoveryPolicy(getFirestore()) : await getActiveDiscoveryPolicy(getDatabase())
    const approvedSources = policy.sources.filter((source) => source.state === 'APPROVED_FOR_PREVIEW' && source.accessMethod === 'GOOGLE_AGENT_SEARCH')
    const approvedPatterns = approvedSources.map((source) => source.urlPattern)
    if (!approvedPatterns.length) {
      return reply.code(409).send({ error: 'DISCOVERY_SOURCE_APPROVAL_REQUIRED', message: 'Record at least one approved Google Agent Search source with terms and a cost ceiling before previewing external results.' })
    }
    const [profile, savedSourceUrls] = await Promise.all([
      useFirestore() ? getFirestoreActiveSearchProfile(getFirestore()) : getActiveSearchProfile(getDatabase()),
      savedQueueSourceUrls(),
    ])
    const requested = new Set(parsed.data.termIds)
    const terms = profile.terms.filter((term) => term.active && requested.has(term.id))
    if (terms.length !== parsed.data.termIds.length) {
      return reply.code(422).send({ error: 'ACTIVE_SEARCH_TERMS_REQUIRED', message: 'Select only active terms from the current search profile. Restore the defaults or activate a term before searching.' })
    }

    await reserveDiscoverySearch(terms.length, policy.monthlyCostCeilingUsd)

    const previews = await Promise.allSettled(terms.map(async (term) => ({
      term,
      preview: limitGoogleAgentSearchPreview(await previewGoogleAgentSearch({ query: term.term, pageSize: 25 }), approvedPatterns),
    })))
    const successes = previews.filter((result): result is PromiseFulfilledResult<{ term: typeof terms[number]; preview: Awaited<ReturnType<typeof previewGoogleAgentSearch>> }> => result.status === 'fulfilled')
    if (!successes.length) {
      const cause = previews.find((result): result is PromiseRejectedResult => result.status === 'rejected')?.reason
      if (cause instanceof GoogleAgentSearchConfigurationError) return reply.code(503).send({ error: 'GOOGLE_AGENT_SEARCH_NOT_CONFIGURED', message: cause.message })
      if (cause instanceof GoogleAgentSearchProviderError) return reply.code(502).send({ error: 'GOOGLE_AGENT_SEARCH_UNAVAILABLE', message: cause.message })
      throw cause instanceof Error ? cause : new Error('Google Agent Search could not complete the selected profile searches.')
    }

    const candidates = new Map<string, { id: string; title: string; url: string; snippet: string | null; source: { name: string; category: DiscoverySourcePlan['category'] }; matchedTerms: string[] }>()
    for (const { term, preview } of successes.map((result) => result.value)) {
      for (const result of preview.results) {
        const source = sourceForGoogleResult(result.url, approvedSources)
        if (!source) continue
        const key = result.url.toLocaleLowerCase()
        const existing = candidates.get(key)
        if (existing) {
          if (!existing.matchedTerms.includes(term.term)) existing.matchedTerms.push(term.term)
          continue
        }
        candidates.set(key, { id: result.id, title: result.title, url: result.url, snippet: result.snippet, source: { name: source.name, category: source.category }, matchedTerms: [term.term] })
      }
    }
    const failedTerms = previews.flatMap((result, index) => result.status === 'rejected' ? [terms[index]?.term ?? 'Unknown term'] : [])
    const filtered = suppressSavedGoogleCandidates([...candidates.values()], savedSourceUrls)
    return {
      preview: {
        profileVersion: profile.version,
        searchedTerms: terms.map((term) => term.term),
        failedTerms,
        results: filtered.newResults.slice(0, 100),
        suppressedExistingCount: filtered.suppressedExistingCount,
      },
    }
  })

  /**
   * Explicit owner action only. A selected, allowlisted result becomes a
   * RESEARCHING queue record immediately; it never becomes an active pursuit
   * and it never creates external communication.
   */
  app.post('/v1/discovery/google-agent-search/save', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = googleAgentSearchSaveSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'VALID_GOOGLE_SEARCH_RESULT_REQUIRED', details: parsed.error.flatten() })
    const policy = useFirestore() ? await getFirestoreActiveDiscoveryPolicy(getFirestore()) : await getActiveDiscoveryPolicy(getDatabase())
    const approvedSources = policy.sources.filter((source) => source.state === 'APPROVED_FOR_PREVIEW' && source.accessMethod === 'GOOGLE_AGENT_SEARCH')
    const source = sourceForGoogleResult(parsed.data.result.url, approvedSources)
    const allowed = limitGoogleAgentSearchPreview({
      query: 'queue-save',
      results: [{ id: parsed.data.result.id, title: parsed.data.result.title, url: parsed.data.result.url, snippet: parsed.data.result.snippet ?? null }],
    }, approvedSources.map((item) => item.urlPattern)).results.length === 1
    if (!source || !allowed) {
      return reply.code(422).send({ error: 'APPROVED_GOOGLE_SEARCH_SOURCE_REQUIRED', message: 'Only a current, approved Google Agent Search result may be saved to the opportunity queue.' })
    }
    if (new URL(parsed.data.result.url).origin !== 'https://wantbuilt.com') {
      return reply.code(422).send({ error: 'SOURCE_VERIFICATION_UNAVAILABLE', message: 'Requester verification is not available for this source. The listing cannot be added automatically.' })
    }
    const verification = await fetchAndVerifyWantBuiltRequest(parsed.data.result.url)
    if (!verification.verified) return reply.code(422).send({ error: 'REQUESTER_NOT_VERIFIED', message: 'The source does not confirm an open request with a requester, or could not be checked. The listing was not saved.' })
    const input = discoveryFromGoogleAgentSearchCandidate(parsed.data.result, source)
    input.source.evidenceExcerpt += `\nRequester identified on source: ${verification.requester}. Source checked: ${new Date().toISOString()}.`
    try {
      const discovery = useFirestore()
        ? await createFirestoreDiscovery(getFirestore(), input, request.identity!)
        : await createDiscovery(getDatabase(), input, request.identity!)
      return reply.code(201).send({ discovery })
    } catch (error) {
      if (error instanceof DuplicateDiscoveryError || error instanceof FirestoreDuplicateDiscoveryError) return reply.code(409).send({ error: 'DUPLICATE_ACTIVE_OPPORTUNITY', message: error.message, opportunityId: error.opportunityId })
      if (error instanceof DiscoveryIntakeError || error instanceof FirestoreIntakeError) return reply.code(422).send({ error: 'DISCOVERY_NOT_READY', message: error.message })
      throw error
    }
  })

  app.get('/v1/dashboard/today', { preHandler: requireVerifiedOwner }, async () => ({ dashboard: useFirestore() ? await getFirestoreTodayDashboard(getFirestore()) : await getTodayDashboard(getDatabase()) }))

  app.post('/v1/tasks', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ pursuitId: z.uuid(), title: z.string().trim().min(1).max(500), dueAt: z.string().datetime({ offset: true }).nullable().optional() }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TASK', details: parsed.error.flatten() })
    try { return reply.code(201).send({ task: useFirestore() ? await createFirestoreTask(getFirestore(), parsed.data, request.identity!) : await createTask(getDatabase(), parsed.data, request.identity!) }) }
    catch (error) { if (error instanceof TaskWorkflowError || error instanceof FirestoreTaskWorkflowError) return reply.code(422).send({ error: 'TASK_NOT_READY', message: error.message }); throw error }
  })

  app.post('/v1/tasks/:taskId/complete', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ taskId: z.uuid() }).safeParse(request.params)
    const confirmation = z.object({ confirmed: z.literal(true) }).safeParse(request.body)
    if (!parsed.success || !confirmation.success) return reply.code(400).send({ error: 'EXPLICIT_CONFIRMATION_REQUIRED' })
    try { return { task: useFirestore() ? await completeFirestoreTask(getFirestore(), parsed.data.taskId, request.identity!) : await completeTask(getDatabase(), parsed.data.taskId, request.identity!) } }
    catch (error) { if (error instanceof TaskWorkflowError || error instanceof FirestoreTaskWorkflowError) return reply.code(422).send({ error: 'TASK_NOT_READY', message: error.message }); throw error }
  })

  app.get('/v1/clients', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ query: z.string().trim().max(200).optional() }).safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_CLIENT_FILTER', details: parsed.error.flatten() })
    return { clients: useFirestore() ? await listFirestoreClients(getFirestore(), parsed.data) : await listClients(getDatabase(), parsed.data) }
  })

  app.get('/v1/clients/:clientId', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ clientId: z.uuid() }).safeParse(request.params)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_CLIENT_ID' })
    try { return { profile: useFirestore() ? await getFirestoreClientProfile(getFirestore(), parsed.data.clientId) : await getClientProfile(getDatabase(), parsed.data.clientId) } }
    catch (error) { if (error instanceof ClientNotFoundError) return reply.code(404).send({ error: 'CLIENT_NOT_FOUND' }); throw error }
  })

  app.post('/v1/clients/:clientId/contacts', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ clientId: z.uuid() }).safeParse(request.params)
    const body = z.object({ fullName: z.string().trim().min(1).max(200), roleTitle: z.string().trim().max(200).nullable().optional(), email: z.string().trim().email().max(320).nullable().optional(), phone: z.string().trim().max(50).nullable().optional(), countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/).nullable().optional(), provenanceNote: z.string().trim().max(2_000).nullable().optional() }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_CONTACT' })
    try { return reply.code(201).send({ contact: useFirestore() ? await createFirestoreContact(getFirestore(), { clientId: params.data.clientId, ...body.data }, request.identity!) : await createContact(getDatabase(), { clientId: params.data.clientId, ...body.data }, request.identity!) }) }
    catch (error) { if (error instanceof ContactWorkflowError || error instanceof FirestoreContactWorkflowError) return reply.code(422).send({ error: 'CONTACT_NOT_READY', message: error.message }); throw error }
  })

  app.post('/v1/clients/:clientId/contacts/:contactId/verify', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ clientId: z.uuid(), contactId: z.uuid() }).safeParse(request.params)
    const body = z.object({ provenanceNote: z.string().trim().min(1).max(2_000), confirmed: z.literal(true) }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'VERIFIED_CONTACT_EVIDENCE_REQUIRED' })
    try {
      const contact = useFirestore()
        ? await verifyFirestoreContact(getFirestore(), { clientId: params.data.clientId, contactId: params.data.contactId, provenanceNote: body.data.provenanceNote }, request.identity!)
        : await verifyContact(getDatabase(), { clientId: params.data.clientId, contactId: params.data.contactId, provenanceNote: body.data.provenanceNote }, request.identity!)
      return { contact }
    } catch (error) { if (error instanceof ContactWorkflowError || error instanceof FirestoreContactWorkflowError) return reply.code(422).send({ error: 'CONTACT_NOT_READY', message: error.message }); throw error }
  })

  app.get('/v1/settings/qualification', { preHandler: requireVerifiedOwner }, async () => {
    const policy = useFirestore() ? await getFirestoreActiveQualificationPolicy(getFirestore()) : await getActiveQualificationPolicy(getDatabase())
    return { policy }
  })

  app.put('/v1/settings/qualification', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ minimumContractValue: z.number().finite().min(0).max(999_999_999_999.99) }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_QUALIFICATION_POLICY', details: parsed.error.flatten() })
    const policy = useFirestore() ? await setFirestoreMinimumContractValue(getFirestore(), parsed.data.minimumContractValue, request.identity!) : await setMinimumContractValue(getDatabase(), parsed.data.minimumContractValue, request.identity!)
    return { policy }
  })

  app.get('/v1/settings/discovery', { preHandler: requireVerifiedOwner }, async () => {
    const policy = useFirestore() ? await getFirestoreActiveDiscoveryPolicy(getFirestore()) : await getActiveDiscoveryPolicy(getDatabase())
    return { policy }
  })

  app.put('/v1/settings/discovery', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = discoveryPolicySchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_DISCOVERY_POLICY', details: parsed.error.flatten() })
    const policy = useFirestore()
      ? await setFirestoreDiscoveryPolicy(getFirestore(), parsed.data, request.identity!)
      : await setDiscoveryPolicy(getDatabase(), parsed.data, request.identity!)
    return { policy }
  })

  app.get('/v1/settings/search-profile', { preHandler: requireVerifiedOwner }, async () => {
    const profile = useFirestore() ? await getFirestoreActiveSearchProfile(getFirestore()) : await getActiveSearchProfile(getDatabase())
    return { profile }
  })

  app.put('/v1/settings/search-profile', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = searchProfileSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_SEARCH_PROFILE', details: parsed.error.flatten() })
    const profile = useFirestore()
      ? await setFirestoreSearchProfile(getFirestore(), parsed.data, request.identity!)
      : await setSearchProfile(getDatabase(), parsed.data, request.identity!)
    return { profile }
  })

  app.post('/v1/settings/search-profile/reset', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = searchProfileResetSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'EXPLICIT_PROFILE_RESET_CONFIRMATION_REQUIRED', details: parsed.error.flatten() })
    const input = { terms: createDefaultSearchTerms() }
    const profile = useFirestore()
      ? await setFirestoreSearchProfile(getFirestore(), input, request.identity!)
      : await setSearchProfile(getDatabase(), input, request.identity!)
    return { profile }
  })

  app.post('/v1/settings/search-profile/ai-suggestions', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = searchSuggestionSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'EXPLICIT_AI_SUGGESTION_CONFIRMATION_REQUIRED', details: parsed.error.flatten() })
    const profile = useFirestore() ? await getFirestoreActiveSearchProfile(getFirestore()) : await getActiveSearchProfile(getDatabase())
    const focus = parsed.data.focus ?? null
    const execution = useFirestore()
      ? await startFirestoreSearchSuggestionExecution(getFirestore(), { profileVersion: profile.version, focusLength: focus?.length ?? 0, requestedBy: request.identity! })
      : null
    try {
      const result = await suggestSearchTerms({ profile, focus })
      if (execution) await finishFirestoreSearchSuggestionExecution(getFirestore(), execution.id, { status: 'SUCCEEDED', model: result.model, suggestionCount: result.suggestions.length })
      return { suggestionRunId: execution?.id ?? null, result }
    } catch (error) {
      const errorCode = error instanceof AbacusAiConfigurationError ? 'NOT_CONFIGURED' : 'PROVIDER_ERROR'
      if (execution) await finishFirestoreSearchSuggestionExecution(getFirestore(), execution.id, { status: 'FAILED', errorCode })
      if (error instanceof AbacusAiConfigurationError) return reply.code(503).send({ error: 'ABACUS_AI_NOT_CONFIGURED', message: error.message })
      if (error instanceof AbacusAiProviderError) return reply.code(502).send({ error: 'ABACUS_AI_UNAVAILABLE', message: error.message })
      throw error
    }
  })

  app.post('/v1/knowledge-base/ai-draft', { preHandler: requireVerifiedSuperadmin }, async (request, reply) => {
    const parsed = knowledgeBaseDraftSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'EXPLICIT_AI_DRAFT_CONFIRMATION_REQUIRED', details: parsed.error.flatten() })
    try {
      const result = await generateKnowledgeBaseDraft({
        topic: parsed.data.topic,
        category: parsed.data.category,
        audience: parsed.data.audience,
        instructions: parsed.data.instructions ?? null,
      })
      return { result }
    } catch (error) {
      if (error instanceof AbacusAiConfigurationError) return reply.code(503).send({ error: 'ABACUS_AI_NOT_CONFIGURED', message: error.message })
      if (error instanceof AbacusAiProviderError) return reply.code(502).send({ error: 'ABACUS_AI_UNAVAILABLE', message: error.message })
      throw error
    }
  })

  app.post('/v1/referrals', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = referralIntakeSchema.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REFERRAL_INTAKE', details: parsed.error.flatten() })
    try {
      const referral = useFirestore() ? await createFirestoreReferral(getFirestore(), parsed.data, request.identity!) : await createReferral(getDatabase(), parsed.data, request.identity!)
      return reply.code(201).send({ referral })
    } catch (error) {
      if (error instanceof ReferralIntakeError || error instanceof FirestoreIntakeError) return reply.code(422).send({ error: 'REFERRAL_NOT_READY', message: error.message })
      throw error
    }
  })

  app.post('/v1/discovery', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = discoveryIntakeSchema.safeParse(request.body)
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ')
      return reply.code(400).send({ error: 'INVALID_DISCOVERY_INTAKE', message, details: parsed.error.flatten() })
    }
    try { return reply.code(201).send({ discovery: useFirestore() ? await createFirestoreDiscovery(getFirestore(), parsed.data, request.identity!) : await createDiscovery(getDatabase(), parsed.data, request.identity!) }) }
    catch (error) {
      if (error instanceof DuplicateDiscoveryError || error instanceof FirestoreDuplicateDiscoveryError) return reply.code(409).send({ error: 'DUPLICATE_ACTIVE_OPPORTUNITY', message: error.message, opportunityId: error.opportunityId })
      if (error instanceof DiscoveryIntakeError || error instanceof FirestoreIntakeError) return reply.code(422).send({ error: 'DISCOVERY_NOT_READY', message: error.message })
      throw error
    }
  })

  app.post('/v1/opportunities/:opportunityId/requalify', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const body = opportunityResearchSchema.safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'VALID_RESEARCH_EVIDENCE_REQUIRED', details: body.success ? undefined : body.error.flatten() })
    try {
      const research = useFirestore()
        ? await requalifyFirestoreOpportunity(getFirestore(), params.data.opportunityId, body.data, request.identity!)
        : await requalifyOpportunity(getDatabase(), params.data.opportunityId, body.data, request.identity!)
      return { research }
    } catch (error) {
      if (error instanceof OpportunityNotFoundError || error instanceof FirestoreOpportunityNotFoundError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND' })
      if (error instanceof OpportunityResearchError || error instanceof FirestoreOpportunityResearchError) return reply.code(422).send({ error: 'REQUALIFICATION_NOT_READY', message: error.message })
      throw error
    }
  })

  app.post('/v1/opportunities/:opportunityId/research-tasks', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const body = z.object({ title: z.string().trim().min(1).max(500), dueAt: z.string().datetime({ offset: true }).nullable().optional() }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_RESEARCH_TASK' })
    try {
      const task = useFirestore()
        ? await createFirestoreResearchTask(getFirestore(), { opportunityId: params.data.opportunityId, ...body.data }, request.identity!)
        : await createResearchTask(getDatabase(), { opportunityId: params.data.opportunityId, ...body.data }, request.identity!)
      return reply.code(201).send({ task })
    } catch (error) { if (error instanceof TaskWorkflowError || error instanceof FirestoreTaskWorkflowError) return reply.code(422).send({ error: 'RESEARCH_TASK_NOT_READY', message: error.message }); throw error }
  })

  app.get('/v1/opportunities', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({
      status: z.enum(opportunityStatuses).optional(),
      contractType: z.enum(opportunityTypes).optional(),
      minimumValue: z.coerce.number().finite().min(0).optional(),
      query: z.string().trim().max(200).optional(),
    }).safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_OPPORTUNITY_FILTER', details: parsed.error.flatten() })
    return { opportunities: useFirestore() ? await listFirestoreOpportunities(getFirestore(), parsed.data) : await listOpportunities(getDatabase(), parsed.data) }
  })

  app.get('/v1/pursuits', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({
      stage: z.enum(pursuitStages).optional(),
      query: z.string().trim().max(200).optional(),
    }).safeParse(request.query)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_PIPELINE_FILTER', details: parsed.error.flatten() })
    return { pursuits: useFirestore() ? await listFirestorePursuits(getFirestore(), parsed.data) : await listPursuits(getDatabase(), parsed.data) }
  })

  app.get('/v1/proposals', { preHandler: requireVerifiedOwner }, async () => ({ proposals: useFirestore() ? await listFirestoreProposals(getFirestore()) : await listProposals(getDatabase()) }))

  app.post('/v1/proposals', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const money = z.number().finite().min(0).max(999_999_999.99).multipleOf(0.01)
    const parsed = z.object({
      pursuitId: z.uuid(), clientLegalName: z.string().trim().min(1).max(250), currency: z.string().regex(/^[A-Z]{3}$/), validityDays: z.number().int().min(1).max(365),
      milestones: z.array(z.object({ objective: z.string().trim().min(1).max(2_000), deliverables: z.array(z.string().trim().min(1).max(1_000)).max(30), acceptanceCriteria: z.array(z.string().trim().min(1).max(1_000)).max(30), internalHours: z.number().finite().min(0).max(100_000), reserveAmount: money, thirdPartyCost: money, clientAmount: money, paymentTrigger: z.string().trim().min(1).max(500) })).min(1).max(20),
    }).safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_PROPOSAL_DRAFT', details: parsed.error.flatten() })
    try { return reply.code(201).send({ proposal: useFirestore() ? await createFirestoreProposal(getFirestore(), parsed.data, request.identity!) : await createProposal(getDatabase(), parsed.data, request.identity!) }) }
    catch (error) { if (error instanceof ProposalWorkspaceError || error instanceof FirestoreProposalWorkspaceError) return reply.code(422).send({ error: 'PROPOSAL_NOT_READY', message: error.message }); throw error }
  })

  app.post('/v1/proposals/:proposalId/:action', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ proposalId: z.uuid(), action: z.enum(['send', 'accept', 'record-contract']) }).safeParse(request.params)
    const confirmation = z.object({ confirmed: z.literal(true) }).safeParse(request.body)
    if (!parsed.success || !confirmation.success) return reply.code(400).send({ error: 'EXPLICIT_CONFIRMATION_REQUIRED' })
    const action = parsed.data.action === 'send' ? 'SENT' : parsed.data.action === 'accept' ? 'ACCEPTED' : 'CONTRACT_RECORDED'
    try { return { proposal: useFirestore() ? await advanceFirestoreProposalLifecycle(getFirestore(), parsed.data.proposalId, action, request.identity!) : await advanceProposalLifecycle(getDatabase(), parsed.data.proposalId, action, request.identity!) } }
    catch (error) { if (error instanceof ProposalWorkspaceError || error instanceof FirestoreProposalWorkspaceError) return reply.code(422).send({ error: 'INVALID_PROPOSAL_ACTION', message: error.message }); throw error }
  })

  app.get('/v1/opportunities/:opportunityId', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const parsed = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_OPPORTUNITY_ID' })
    try { return { detail: useFirestore() ? await getFirestoreOpportunityDetail(getFirestore(), parsed.data.opportunityId) : await getOpportunityDetail(getDatabase(), parsed.data.opportunityId) } }
    catch (error) { if (error instanceof OpportunityNotFoundError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND' }); throw error }
  })

  app.delete('/v1/opportunities/:opportunityId', { preHandler: requireVerifiedSuperadmin }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const confirmation = z.object({ confirmed: z.literal(true) }).safeParse(request.body)
    if (!params.success || !confirmation.success) return reply.code(400).send({ error: 'EXPLICIT_QUEUE_REMOVAL_CONFIRMATION_REQUIRED' })
    try {
      const removal = useFirestore()
        ? await removeFirestoreOpportunityFromQueue(getFirestore(), params.data.opportunityId, request.identity!)
        : await removeOpportunityFromQueue(getDatabase(), params.data.opportunityId, request.identity!)
      return { removal }
    } catch (error) {
      if (error instanceof OpportunityNotFoundError || error instanceof FirestoreOpportunityNotFoundError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND' })
      if (error instanceof OpportunityRemovalError || error instanceof FirestoreOpportunityRemovalError) return reply.code(422).send({ error: 'OPPORTUNITY_NOT_REMOVABLE', message: error.message })
      throw error
    }
  })

  app.post('/v1/opportunities/:opportunityId/approve', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const body = z.object({ nextAction: z.string().trim().min(1).max(500), nextActionDueAt: z.string().datetime({ offset: true }).nullable().optional(), confirmed: z.literal(true) }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'EXPLICIT_APPROVAL_REQUIRED' })
    try {
      const approval = useFirestore()
        ? await approveFirestoreOpportunity(getFirestore(), { opportunityId: params.data.opportunityId, nextAction: body.data.nextAction, nextActionDueAt: body.data.nextActionDueAt }, request.identity!)
        : await approveOpportunity(getDatabase(), { opportunityId: params.data.opportunityId, nextAction: body.data.nextAction, nextActionDueAt: body.data.nextActionDueAt }, request.identity!)
      return { approval }
    } catch (error) {
      if (error instanceof OpportunityNotFoundError || error instanceof FirestoreOpportunityNotFoundError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND' })
      if (error instanceof OpportunityApprovalError || error instanceof FirestoreOpportunityApprovalError) return reply.code(422).send({ error: 'OPPORTUNITY_NOT_READY_FOR_APPROVAL', message: error.message })
      throw error
    }
  })

  app.post('/v1/opportunities/:opportunityId/review-state', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const body = z.object({ reviewState: z.enum(['RESEARCHING', 'NURTURE', 'REJECTED']), reason: z.string().trim().max(2_000).nullable().optional(), confirmed: z.literal(true) }).superRefine((value, context) => {
      if (value.reviewState === 'REJECTED' && !value.reason) context.addIssue({ code: 'custom', path: ['reason'], message: 'A rejection reason is required.' })
    }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'VALID_REVIEW_DECISION_REQUIRED' })
    try {
      const review = useFirestore()
        ? await setFirestoreOpportunityReviewState(getFirestore(), { opportunityId: params.data.opportunityId, reviewState: body.data.reviewState, reason: body.data.reason }, request.identity!)
        : await setOpportunityReviewState(getDatabase(), { opportunityId: params.data.opportunityId, reviewState: body.data.reviewState, reason: body.data.reason }, request.identity!)
      return { review }
    } catch (error) {
      if (error instanceof OpportunityNotFoundError || error instanceof FirestoreOpportunityNotFoundError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND' })
      if (error instanceof OpportunityReviewError || error instanceof FirestoreOpportunityReviewError) return reply.code(422).send({ error: 'INVALID_REVIEW_DECISION', message: error.message })
      throw error
    }
  })

  app.post('/v1/opportunities/:opportunityId/notes', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ opportunityId: z.uuid() }).safeParse(request.params)
    const body = z.object({ note: z.string().trim().min(1).max(10_000) }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_OPPORTUNITY_NOTE' })
    try { return reply.code(201).send({ activity: useFirestore() ? await addFirestoreOpportunityNote(getFirestore(), params.data.opportunityId, body.data.note, request.identity!) : await addOpportunityNote(getDatabase(), params.data.opportunityId, body.data.note, request.identity!) }) }
    catch (error) { if (error instanceof OpportunityNoteError || error instanceof FirestoreOpportunityNoteError) return reply.code(404).send({ error: 'OPPORTUNITY_NOT_FOUND', message: error.message }); throw error }
  })

  app.post('/v1/pursuits/:pursuitId/transition', { preHandler: requireVerifiedOwner }, async (request, reply) => {
    const params = z.object({ pursuitId: z.uuid() }).safeParse(request.params)
    const body = z.object({ nextStage: z.enum(pursuitStages), nextAction: z.string().trim().max(500), nextActionDueAt: z.string().datetime({ offset: true }).nullable().optional(), reason: z.string().trim().max(2_000).nullable().optional() }).safeParse(request.body)
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_PIPELINE_TRANSITION' })
    try { return { transition: useFirestore() ? await transitionFirestorePursuit(getFirestore(), { pursuitId: params.data.pursuitId, ...body.data }, request.identity!) : await transitionPursuit(getDatabase(), { pursuitId: params.data.pursuitId, ...body.data }, request.identity!) } }
    catch (error) {
      if (error instanceof OpportunityNotFoundError || error instanceof FirestoreOpportunityNotFoundError) return reply.code(404).send({ error: 'PURSUIT_NOT_FOUND' })
      if (error instanceof PipelineTransitionError || error instanceof FirestorePipelineTransitionError) return reply.code(422).send({ error: 'INVALID_PIPELINE_TRANSITION', message: error.message })
      throw error
    }
  })

  app.addHook('onClose', async () => database?.end())

  return app
}
