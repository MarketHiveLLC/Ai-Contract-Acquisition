export type QualificationPolicy = { id: string; version: number; minimumContractValue: number; effectiveAt: string | null }
export type DiscoverySourcePlan = {
  id: string
  name: string
  urlPattern: string
  category: 'DIRECT_PRIVATE' | 'PRIVATE_RFP' | 'MARKETPLACE' | 'SUBCONTRACT'
  accessMethod: 'GOOGLE_AGENT_SEARCH' | 'OFFICIAL_API' | 'AUTHORIZED_ACCOUNT' | 'MANUAL_REVIEW'
  termsUrl: string | null
  notes: string | null
  monthlyCostCeilingUsd: number | null
  state: 'PROPOSED' | 'MANUAL_ONLY' | 'APPROVED_FOR_PREVIEW' | 'DISABLED' | 'REVOKED'
}
export type DiscoveryPolicy = {
  id: string
  version: number
  executionMode: 'MANUAL_ONLY'
  intendedCadence: 'TWICE_DAILY'
  monthlyCostCeilingUsd: number | null
  sources: DiscoverySourcePlan[]
  effectiveAt: string | null
}
export type SearchTermCategory = 'CUSTOM_SOFTWARE' | 'AI_AUTOMATION' | 'CLOUD_DATA' | 'PRIVATE_PROCUREMENT' | 'PARTNERSHIPS'
export type SearchTerm = { id: string; term: string; category: SearchTermCategory; active: boolean }
export type SearchProfile = { id: string; version: number; terms: SearchTerm[]; effectiveAt: string | null }
export type SearchTermSuggestion = { term: string; category: SearchTermCategory; rationale: string }
export type SearchTermSuggestionResult = {
  workflowVersion: 'search-term-suggestions.v1'
  model: string
  suggestions: SearchTermSuggestion[]
}
export type KnowledgeBaseCategory = 'Getting Started' | 'Opportunity Discovery' | 'Qualification' | 'Referrals' | 'Client Management' | 'Sales Pipeline' | 'Proposals' | 'AI Tools' | 'Integrations' | 'Troubleshooting'
export type KnowledgeBaseDraftResult = {
  workflowVersion: 'knowledge-base-draft.v1'
  model: string
  title: string
  description: string
  tags: string[]
  outline: string[]
  content: string
}
export type GoogleAgentSearchProfilePreview = {
  profileVersion: number
  searchedTerms: string[]
  failedTerms: string[]
  suppressedExistingCount: number
  results: {
    id: string
    title: string
    url: string
    snippet: string | null
    source: { name: string; category: DiscoverySourcePlan['category'] }
    matchedTerms: string[]
  }[]
}
export type OpportunitySummary = { id: string; title: string; clientName: string; contractType: 'REFERRAL' | 'DIRECT_PRIVATE' | 'PRIVATE_RFP' | 'MARKETPLACE' | 'SUBCONTRACT'; status: string; estimatedValue: number | null; valueLowerBound: number | null; jurisdiction: string | null; score: number | null; grade: string | null; qualificationCode: string | null; createdAt: string }
export type OpportunityDetail = { opportunity: { id: string; title: string; needSummary: string; contractType: string; status: string; estimatedValue: number | null; valueLowerBound: number | null; jurisdiction: string | null; recommendedNextAction: string | null; recommendedNextActionDueAt: string | null }; client: { id: string; name: string; website: string | null; countryCode: string | null; industry: string | null }; source: { type: string; providerKey: string | null; externalId: string | null; receivedAt: string; evidence: { id: string; excerpt: string; sourceUrl: string | null; capturedAt: string }[] } | null; referral: { referrer_name: string; referrer_organization: string | null; relationship_strength: string; introduction_status: string; relationship_notes: string | null; contact_name: string | null; contact_role: string | null; contact_email: string | null } | null; qualification: { eligible: boolean; result: { code?: string; minimumContractValue?: number }; qualification_policy_version: number } | null; scorecard: { totalScore: number | null; grade: string; recommendation: string; dimensions: { dimension: string; rating: number; contribution: number }[] } | null; pursuit: { id: string; currentStage: string; nextAction: string; nextActionDueAt: string | null; allowedNextStages: string[] } | null; tasks: { id: string; title: string; dueAt: string | null; completedAt: string | null; scope?: 'RESEARCH' | 'PURSUIT' }[]; activities: { type: string; details: unknown; occurredAt: string }[] }
export type PipelinePursuit = { id: string; opportunityId: string; title: string; clientName: string; contractType: string; currentStage: string; estimatedValue: number; nextAction: string; nextActionDueAt: string | null; stageEnteredAt: string; updatedAt: string }
export type ProposalSummary = { id: string; version: number; status: string; clientLegalName: string; currency: string; validityDays: number; createdAt: string; sentAt: string | null; acceptedAt: string | null; pursuitId: string; opportunityId: string; title: string; clientName: string; contractType: string; clientTotal: number; milestoneCount: number; contractRecorded: boolean }
export type ClientSummary = { id: string; name: string; industry: string | null; countryCode: string | null; verificationStatus: string; opportunityCount: number; lastOpportunityAt: string | null }
export type ClientProfile = { client: { id: string; name: string; legalName: string | null; website: string | null; countryCode: string | null; industry: string | null; verificationStatus: string }; contacts: { id: string; name: string; roleTitle: string | null; countryCode: string | null; verificationStatus: string; email: string | null; phone: string | null }[]; opportunities: { id: string; title: string; contractType: string; status: string; estimatedValue: number | null; currentStage: string | null; score: number | null }[]; referrals: { referrerName: string; referrerOrganization: string | null; relationshipStrength: string; introductionStatus: string }[]; activities: { type: string; occurredAt: string }[] }
export type TodayDashboard = { metrics: { activePursuits: number; activeValue: number; overdueActions: number; dueToday: number }; nextActions: { pursuitId: string; opportunityId: string; title: string; clientName: string; currentStage: string; nextAction: string; dueAt: string | null }[]; tasks: { id: string; pursuitId: string; opportunityId: string; title: string; taskTitle: string; dueAt: string | null }[]; highValue: { opportunityId: string; title: string; clientName: string; score: number; estimatedValue: number | null; contractType: string }[] }
export type ReferralIntake = {
  referrerName: string; referrerOrganization?: string | null; relationshipStrength: 'WEAK' | 'MODERATE' | 'STRONG' | 'TRUSTED'; relationshipNotes?: string | null
  introductionStatus: 'INTRODUCTION_REQUESTED' | 'INTRODUCED' | 'DIRECT_CONTACT_AUTHORIZED' | 'NOT_REQUESTED'; directContactAuthorizedBy?: string | null
  client: { canonicalName: string; website?: string | null; countryCode?: string | null; industry?: string | null }
  contact?: { fullName: string; roleTitle?: string | null; email?: string | null; phone?: string | null } | null
  opportunity: { title: string; needSummary: string; estimatedValue?: number | null; valueLowerBound?: number | null; jurisdiction?: string | null; capabilitySupported: boolean; milestoneReady: boolean; sourceSufficient: boolean; ratings: Record<'economics' | 'capabilityFit' | 'clientAccess' | 'scopeQuality' | 'timing' | 'riskConfidence', number>; nextAction?: string | null }
}
export type DiscoveryIntake = {
  source: { sourceType: 'MANUAL' | 'FILE_IMPORT' | 'CONNECTOR' | 'MARKETPLACE' | 'RFP' | 'EMAIL'; providerKey?: string | null; externalId?: string | null; sourceUrl?: string | null; evidenceExcerpt: string }
  client: { canonicalName: string; legalName?: string | null; website?: string | null; countryCode?: string | null; industry?: string | null }
  opportunity: { title: string; needSummary: string; contractType: OpportunitySummary['contractType'] | 'STAFFING'; estimatedValue?: number | null; valueLowerBound?: number | null; jurisdiction?: string | null; capabilitySupported: boolean; milestoneReady: boolean; sourceSufficient: boolean; ratings: ReferralIntake['opportunity']['ratings']; nextAction?: string | null }
}
type ApiError = { error?: string; message?: string; details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } }
const apiUrl = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3000'

function errorMessage(body: ApiError, status: number) {
  if (body.message) return body.message
  const formError = body.details?.formErrors?.[0]
  if (formError) return formError
  const fieldError = Object.entries(body.details?.fieldErrors ?? {}).find(([, messages]) => messages[0])
  if (fieldError) return `${fieldError[0]}: ${fieldError[1][0]}`
  return body.error ?? `Request failed (${status}).`
}

async function request<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init?.headers } })
  if (!response.ok) { const body = await response.json().catch(() => ({})) as ApiError; throw new Error(errorMessage(body, response.status)) }
  return response.json() as Promise<T>
}
export async function getQualificationPolicy(token: string) { return request<{ policy: QualificationPolicy }>('/v1/settings/qualification', token) }
export async function getDiscoveryPolicy(token: string) { return request<{ policy: DiscoveryPolicy }>('/v1/settings/discovery', token) }
export type IntegrationStatus = {
  firestore: {
    status: 'NOT_CONFIGURED' | 'SERVER_READY'
    accessModel: 'SERVER_ONLY'
    projectConfigured: boolean
    credentialSourceConfigured: boolean
    message: string
  }
  googleAgentSearch: {
    status: 'NOT_CONFIGURED' | 'READY_FOR_PREVIEW'
    mode: 'CURATED_WEBSITE_SEARCH'
    projectConfigured: boolean
    searchAppConfigured: boolean
    serviceCredentialConfigured: boolean
    message: string
  }
  googleWorkspace: {
    status: 'NOT_CONFIGURED' | 'OAUTH_CONNECTION_REQUIRED'
    gmailInbound: { status: 'NOT_CONFIGURED' | 'OAUTH_CONNECTION_REQUIRED'; accessModel: 'READ_ONLY_REVIEW'; message: string }
    message: string
  }
  organizationVerification: {
    companiesHouse: { status: 'NOT_CONFIGURED' | 'API_KEY_CONFIGURED'; coverage: 'UNITED_KINGDOM'; message: string }
    openCorporates: { status: 'NOT_CONFIGURED' | 'API_KEY_CONFIGURED'; coverage: 'GLOBAL'; message: string }
  }
  abacusAi: {
    status: 'NOT_CONFIGURED' | 'READY_FOR_OWNER_SUGGESTIONS'
    workflow: 'SEARCH_TERM_SUGGESTIONS'
    externallyCallable: boolean
    message: string
    knowledgeBaseWriter?: {
      status: 'NOT_CONFIGURED' | 'READY_FOR_SUPERADMIN_DRAFTING'
      workflow: 'KNOWLEDGE_BASE_DRAFTING'
      externallyCallable: boolean
      message: string
    }
  }
}
export async function getIntegrationStatus() { const response = await fetch(`${apiUrl}/v1/integrations`); if (!response.ok) throw new Error('Unable to load integration status.'); return response.json() as Promise<IntegrationStatus> }
export async function previewGoogleAgentSearch(token: string, query: string) { return request<{ preview: { query: string; results: { id: string; title: string; url: string; snippet: string | null }[]; suppressedExistingCount: number } }>('/v1/discovery/google-agent-search/preview', token, { method: 'POST', body: JSON.stringify({ query, pageSize: 25 }) }) }
export async function previewGoogleAgentSearchProfile(token: string, termIds: string[]) {
  return request<{ preview: GoogleAgentSearchProfilePreview }>('/v1/discovery/google-agent-search/profile-preview', token, {
    method: 'POST', body: JSON.stringify({ termIds, confirmed: true }),
  })
}
export type GoogleAgentSearchQueueCandidate = {
  id: string
  title: string
  url: string
  snippet?: string | null
  matchedTerms?: string[]
}
export async function saveGoogleAgentSearchCandidate(token: string, result: GoogleAgentSearchQueueCandidate) {
  return request<{ discovery: { opportunityId: string; quarantined: boolean; qualification: { eligible: boolean; code: string } } }>('/v1/discovery/google-agent-search/save', token, {
    method: 'POST', body: JSON.stringify({ result, confirmed: true }),
  })
}
export async function updateQualificationPolicy(token: string, minimumContractValue: number) { return request<{ policy: QualificationPolicy }>('/v1/settings/qualification', token, { method: 'PUT', body: JSON.stringify({ minimumContractValue }) }) }
export async function updateDiscoveryPolicy(token: string, input: Pick<DiscoveryPolicy, 'intendedCadence' | 'monthlyCostCeilingUsd' | 'sources'>) { return request<{ policy: DiscoveryPolicy }>('/v1/settings/discovery', token, { method: 'PUT', body: JSON.stringify(input) }) }
export async function getSearchProfile(token: string) { return request<{ profile: SearchProfile }>('/v1/settings/search-profile', token) }
export async function updateSearchProfile(token: string, input: Pick<SearchProfile, 'terms'>) { return request<{ profile: SearchProfile }>('/v1/settings/search-profile', token, { method: 'PUT', body: JSON.stringify(input) }) }
export async function resetSearchProfile(token: string) { return request<{ profile: SearchProfile }>('/v1/settings/search-profile/reset', token, { method: 'POST', body: JSON.stringify({ confirmed: true }) }) }
export async function suggestSearchTerms(token: string, focus: string | null) {
  return request<{ suggestionRunId: string | null; result: SearchTermSuggestionResult }>('/v1/settings/search-profile/ai-suggestions', token, {
    method: 'POST', body: JSON.stringify({ focus, confirmed: true }),
  })
}
export async function generateKnowledgeBaseDraft(token: string, input: { topic: string; category: KnowledgeBaseCategory; audience: string; instructions: string | null }) {
  return request<{ result: KnowledgeBaseDraftResult }>('/v1/knowledge-base/ai-draft', token, {
    method: 'POST', body: JSON.stringify({ ...input, confirmed: true }),
  })
}
export async function createReferral(token: string, referral: ReferralIntake) { return request<{ referral: { referralId: string; opportunityId: string; pursuitId: string | null; qualification: { eligible: boolean; code: string; minimumContractValue: number }; score: { total: number | null; grade: string } } }>('/v1/referrals', token, { method: 'POST', body: JSON.stringify(referral) }) }
export async function createDiscovery(token: string, discovery: DiscoveryIntake) { return request<{ discovery: { opportunityId: string; pursuitId: string | null; quarantined: boolean; qualification: { eligible: boolean; code: string }; score: { total: number | null; grade: string } } }>('/v1/discovery', token, { method: 'POST', body: JSON.stringify(discovery) }) }
export async function getOpportunities(token: string, filters: { status?: string; contractType?: string; minimumValue?: string; query?: string }) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value).map(([key, value]) => [key, value ?? '']))
  return request<{ opportunities: OpportunitySummary[] }>(`/v1/opportunities?${query}`, token)
}
export async function getOpportunityDetail(token: string, id: string) { return request<{ detail: OpportunityDetail }>(`/v1/opportunities/${id}`, token) }
export async function removeOpportunityFromQueue(token: string, opportunityId: string) { return request<{ removal: { opportunityId: string; removedAt: string } }>(`/v1/opportunities/${opportunityId}`, token, { method: 'DELETE', body: JSON.stringify({ confirmed: true }) }) }
export async function approveOpportunity(token: string, opportunityId: string, input: { nextAction: string; nextActionDueAt?: string | null }) { return request<{ approval: { opportunityId: string; pursuitId: string; currentStage: string } }>(`/v1/opportunities/${opportunityId}/approve`, token, { method: 'POST', body: JSON.stringify({ ...input, confirmed: true }) }) }
export async function setOpportunityReviewState(token: string, opportunityId: string, input: { reviewState: 'RESEARCHING' | 'NURTURE' | 'REJECTED'; reason?: string | null }) { return request<{ review: { opportunityId: string; previousState: string; reviewState: string } }>(`/v1/opportunities/${opportunityId}/review-state`, token, { method: 'POST', body: JSON.stringify({ ...input, confirmed: true }) }) }
export async function addOpportunityNote(token: string, opportunityId: string, note: string) { return request<{ activity: { id: string; occurredAt: string } }>(`/v1/opportunities/${opportunityId}/notes`, token, { method: 'POST', body: JSON.stringify({ note }) }) }
export type OpportunityResearch = { evidenceExcerpt: string; sourceUrl?: string | null; estimatedValue?: number | null; valueLowerBound?: number | null; jurisdiction?: string | null; capabilitySupported: boolean; milestoneReady: boolean; sourceSufficient: boolean; ratings: ReferralIntake['opportunity']['ratings']; nextAction?: string | null }
export async function requalifyOpportunity(token: string, opportunityId: string, input: OpportunityResearch) { return request<{ research: { opportunityId: string; status: string; qualification: { eligible: boolean; code: string }; score: { total: number | null; grade: string } } }>(`/v1/opportunities/${opportunityId}/requalify`, token, { method: 'POST', body: JSON.stringify(input) }) }
export async function createResearchTask(token: string, opportunityId: string, input: { title: string; dueAt?: string | null }) { return request<{ task: { id: string } }>(`/v1/opportunities/${opportunityId}/research-tasks`, token, { method: 'POST', body: JSON.stringify(input) }) }
export async function getPursuits(token: string, filters: { stage?: string; query?: string }) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value).map(([key, value]) => [key, value ?? '']))
  return request<{ pursuits: PipelinePursuit[] }>(`/v1/pursuits?${query}`, token)
}
export async function getProposals(token: string) { return request<{ proposals: ProposalSummary[] }>('/v1/proposals', token) }
export async function getClients(token: string, query = '') { return request<{ clients: ClientSummary[] }>(`/v1/clients?${new URLSearchParams(query ? { query } : {})}`, token) }
export async function getClientProfile(token: string, id: string) { return request<{ profile: ClientProfile }>(`/v1/clients/${id}`, token) }
export async function createContact(token: string, clientId: string, contact: { fullName: string; roleTitle?: string | null; email?: string | null; phone?: string | null; countryCode?: string | null; provenanceNote?: string | null }) { return request<{ contact: { id: string; verificationStatus: string } }>(`/v1/clients/${clientId}/contacts`, token, { method: 'POST', body: JSON.stringify(contact) }) }
export async function verifyContact(token: string, clientId: string, contactId: string, provenanceNote: string) { return request<{ contact: { id: string; verificationStatus: 'VERIFIED' } }>(`/v1/clients/${clientId}/contacts/${contactId}/verify`, token, { method: 'POST', body: JSON.stringify({ provenanceNote, confirmed: true }) }) }
export async function getTodayDashboard(token: string) { return request<{ dashboard: TodayDashboard }>('/v1/dashboard/today', token) }
export async function createTask(token: string, task: { pursuitId: string; title: string; dueAt?: string | null }) { return request<{ task: { id: string } }>('/v1/tasks', token, { method: 'POST', body: JSON.stringify(task) }) }
export async function completeTask(token: string, taskId: string) { return request<{ task: { id: string; completedAt: string } }>(`/v1/tasks/${taskId}/complete`, token, { method: 'POST', body: JSON.stringify({ confirmed: true }) }) }
export async function createProposal(token: string, proposal: { pursuitId: string; clientLegalName: string; currency: string; validityDays: number; milestones: { objective: string; deliverables: string[]; acceptanceCriteria: string[]; internalHours: number; reserveAmount: number; thirdPartyCost: number; clientAmount: number; paymentTrigger: string }[] }) {
  return request<{ proposal: { id: string; version: number; status: string } }>('/v1/proposals', token, { method: 'POST', body: JSON.stringify(proposal) })
}
export async function advanceProposal(token: string, proposalId: string, action: 'send' | 'accept' | 'record-contract') { return request<{ proposal: { id: string; status: string; contractRecorded: boolean } }>(`/v1/proposals/${proposalId}/${action}`, token, { method: 'POST', body: JSON.stringify({ confirmed: true }) }) }
export async function transitionPursuit(token: string, pursuitId: string, input: { nextStage: string; nextAction: string; reason?: string }) { return request<{ transition: { currentStage: string } }>(`/v1/pursuits/${pursuitId}/transition`, token, { method: 'POST', body: JSON.stringify(input) }) }
