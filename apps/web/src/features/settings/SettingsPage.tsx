import { useEffect, useState, type FormEvent } from 'react'
import type { OwnerSession } from '../../auth/session.js'
import {
  getDiscoveryPolicy,
  getIntegrationStatus,
  getQualificationPolicy,
  getSearchProfile,
  previewGoogleAgentSearch,
  resetSearchProfile,
  saveGoogleAgentSearchCandidate,
  suggestSearchTerms,
  updateDiscoveryPolicy,
  updateQualificationPolicy,
  updateSearchProfile,
  type DiscoveryPolicy,
  type DiscoverySourcePlan,
  type IntegrationStatus,
  type SearchProfile,
  type SearchTerm,
  type SearchTermCategory,
  type SearchTermSuggestion,
} from '../../lib/api.js'
import { PageHeader } from '../../App.js'
import { FormHelp } from '../../components/ui/FormHelp.js'
import type { DiscoveryDraft } from '../discovery/discovery-draft.js'
import { sourceTemplates, type SourcePlanTemplate } from './discovery-source-templates.js'

type RequestState = 'idle' | 'loading' | 'saving' | 'error' | 'success'

const sourceCategories = [['DIRECT_PRIVATE', 'Direct private'], ['PRIVATE_RFP', 'Private RFP'], ['MARKETPLACE', 'Marketplace'], ['SUBCONTRACT', 'Private subcontract']] as const
const accessMethods = [['GOOGLE_AGENT_SEARCH', 'Google Agent Search'], ['OFFICIAL_API', 'Official API'], ['AUTHORIZED_ACCOUNT', 'Authorized account / approved export'], ['MANUAL_REVIEW', 'Manual review']] as const
const sourceStates = [['PROPOSED', 'Proposed'], ['MANUAL_ONLY', 'Manual only'], ['APPROVED_FOR_PREVIEW', 'Approved for preview'], ['DISABLED', 'Disabled'], ['REVOKED', 'Revoked']] as const
const searchTermCategoryLabels: Record<SearchTermCategory, string> = {
  CUSTOM_SOFTWARE: 'Custom software',
  AI_AUTOMATION: 'AI & automation',
  CLOUD_DATA: 'Cloud & data',
  PRIVATE_PROCUREMENT: 'Private procurement',
  PARTNERSHIPS: 'Partnerships & subcontracts',
}
const searchTermCategories = Object.entries(searchTermCategoryLabels) as [SearchTermCategory, string][]

function blankSource(): DiscoverySourcePlan {
  return { id: crypto.randomUUID(), name: '', urlPattern: 'https://', category: 'PRIVATE_RFP', accessMethod: 'GOOGLE_AGENT_SEARCH', termsUrl: null, notes: null, monthlyCostCeilingUsd: null, state: 'PROPOSED' }
}

export function SettingsPage({ session, requestSignIn, onReviewSearchResult, onSavedSearchResult }: { session: OwnerSession | null; requestSignIn: () => void; onReviewSearchResult: (draft: DiscoveryDraft) => void; onSavedSearchResult: (opportunityId: string) => void }) {
  const [value, setValue] = useState('')
  const [version, setVersion] = useState<number | null>(null)
  const [state, setState] = useState<RequestState>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null)

  const loadIntegrations = () => void getIntegrationStatus().then(setIntegrations).catch(() => setIntegrations(null))
  useEffect(() => {
    if (!session) return
    setState('loading')
    void session.token().then(getQualificationPolicy).then(({ policy }) => {
      setValue(String(policy.minimumContractValue)); setVersion(policy.version); setState('idle')
    }).catch(() => { setState('error'); setMessage('Unable to load the active policy. Check the API and owner configuration.') })
  }, [session])
  useEffect(loadIntegrations, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session) { requestSignIn(); return }
    const next = Number(value)
    if (!Number.isFinite(next) || next < 0) { setState('error'); setMessage('Enter a non-negative minimum contract value.'); return }
    setState('saving'); setMessage(null)
    try {
      const { policy } = await updateQualificationPolicy(await session.token(), next)
      setValue(String(policy.minimumContractValue)); setVersion(policy.version); setState('success'); setMessage(`Minimum contract value updated. Policy version ${policy.version} is active.`)
    } catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to update the policy.') }
  }

  return <div className="page-container">
    <PageHeader title="Settings" eyebrow="Configuration · Owner only"><p className="text-secondary mb-0">Changes are versioned and audited. They affect future qualification and discovery decisions only.</p></PageHeader>
    <div className="row g-4"><div className="col-lg-7"><section className="card surface-card settings-card"><div className="card-body p-4">
      <p className="eyebrow">Qualification policy</p><h2 className="h5">Minimum contract value</h2>
      <p className="text-secondary small">The default is $15,000. Lower it only when accepting smaller fixed-price, milestone-based engagements is intentional. Staffing work is excluded regardless of this setting.</p>
      {!session ? <><div className="alert alert-secondary">Sign in as the configured owner to view or change this policy.</div><button className="btn btn-primary" type="button" onClick={requestSignIn}>Sign in to manage policy</button></> : <form onSubmit={save}><label className="form-label d-block" htmlFor="minimum-contract-value">Minimum value (USD)<input className="form-control settings-input" id="minimum-contract-value" type="number" min="0" step="1" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} required disabled={state === 'loading' || state === 'saving'} /></label><div className="d-flex align-items-center gap-3"><button className="btn btn-primary" type="submit" disabled={state === 'loading' || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save policy'}</button>{version && <span className="small text-secondary">Active version {version}</span>}</div></form>}
      {message && <div className={`alert alert-${state === 'error' ? 'danger' : 'success'} mt-3 mb-0`} role="status">{message}</div>}
    </div></section></div><div className="col-lg-5"><Readiness integrations={integrations} /></div></div>
    {session && <SearchProfileControls session={session} integration={integrations?.abacusAi ?? null} />}
    {session && <DiscoveryControls session={session} />}
    {session && <GooglePreview session={session} integration={integrations?.googleAgentSearch ?? null} onReview={onReviewSearchResult} onSaved={onSavedSearchResult} />}
    <section className="card surface-card mt-4"><div className="card-body p-4"><p className="eyebrow">Privacy and decision controls</p><h2 className="h5">Human approval remains required</h2><p className="small text-secondary mb-0">AI may assist with analysis and drafting when enabled, but it cannot communicate externally, accept terms, sign contracts, or silently change critical records. Internal estimating rates remain excluded from client-facing output.</p></div></section>
  </div>
}

function Readiness({ integrations }: { integrations: IntegrationStatus | null }) {
  return <section className="card surface-card h-100"><div className="card-body p-4">
    <p className="eyebrow">System readiness</p><h2 className="h5">Storage and integrations</h2>
    {integrations ? <dl className="mb-3">
      <Status label="Firestore" value={integrations.firestore.status} />
      <Status label="Google Agent Search" value={integrations.googleAgentSearch.status} />
      <Status label="Gmail inbound review" value={integrations.googleWorkspace.gmailInbound.status} />
      <Status label="Companies House" value={integrations.organizationVerification.companiesHouse.status} />
      <Status label="OpenCorporates" value={integrations.organizationVerification.openCorporates.status} />
      <Status label="Abacus.AI" value={integrations.abacusAi.status} />
    </dl> : <p className="small text-secondary">Checking integration status…</p>}
    {integrations?.firestore && <ReadinessNotice ready={integrations.firestore.status === 'SERVER_READY'} title="Server-only data store." message={integrations.firestore.message} />}
    {integrations?.googleAgentSearch && <ReadinessNotice ready={integrations.googleAgentSearch.status === 'READY_FOR_PREVIEW'} title="Curated private-RFP discovery." message={integrations.googleAgentSearch.message} />}
    {integrations?.googleWorkspace && <ReadinessNotice ready={false} title="Inbound Gmail review only." message={integrations.googleWorkspace.gmailInbound.message} />}
    {integrations?.organizationVerification && <ReadinessNotice ready={false} title="Organization verification only." message={`${integrations.organizationVerification.companiesHouse.message} ${integrations.organizationVerification.openCorporates.message}`} />}
    {integrations?.abacusAi && <ReadinessNotice ready={integrations.abacusAi.status === 'READY_FOR_OWNER_SUGGESTIONS'} title="Abacus.AI search-term suggestions." message={integrations.abacusAi.message} />}
    <p className="small text-secondary mb-0">Live integrations are disabled until server-side credentials and explicit authorization are configured. This application will never send messages, create events, share documents automatically.</p>
  </div></section>
}

function ReadinessNotice({ ready, title, message }: { ready: boolean; title: string; message: string }) {
  return <div className={`alert ${ready ? 'alert-success' : 'alert-secondary'} small mb-3`} role="status"><strong>{title}</strong><br />{message}</div>
}

function Status({ label, value }: { label: string; value: string }) { return <div className="d-flex justify-content-between border-bottom py-2"><dt>{label}</dt><dd className="mb-0 text-secondary">{value.replaceAll('_', ' ')}</dd></div> }

function blankSearchTerm(): SearchTerm {
  return { id: crypto.randomUUID(), term: '', category: 'CUSTOM_SOFTWARE', active: true }
}

function normalisedSearchTerm(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

function SearchProfileControls({ session, integration }: { session: OwnerSession; integration: IntegrationStatus['abacusAi'] | null }) {
  const [profile, setProfile] = useState<SearchProfile | null>(null)
  const [state, setState] = useState<RequestState>('loading')
  const [message, setMessage] = useState<string | null>(null)
  const [focus, setFocus] = useState('')
  const [suggestions, setSuggestions] = useState<SearchTermSuggestion[]>([])
  const [suggesting, setSuggesting] = useState(false)

  useEffect(() => {
    setState('loading')
    void session.token().then(getSearchProfile).then(({ profile: loaded }) => {
      setProfile(loaded); setState('idle')
    }).catch((error) => {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to load the active search profile.')
    })
  }, [session])

  function replaceTerm(index: number, next: SearchTerm) {
    if (profile) setProfile({ ...profile, terms: profile.terms.map((term, currentIndex) => currentIndex === index ? next : term) })
  }

  function addSuggestion(suggestion: SearchTermSuggestion) {
    if (!profile) return
    const key = normalisedSearchTerm(suggestion.term)
    if (profile.terms.some((term) => normalisedSearchTerm(term.term) === key)) return
    setProfile({ ...profile, terms: [...profile.terms, { id: crypto.randomUUID(), term: suggestion.term, category: suggestion.category, active: true }] })
    setSuggestions((current) => current.filter((item) => normalisedSearchTerm(item.term) !== key))
    setMessage(`“${suggestion.term}” is staged in the profile. Save the profile to make it active.`)
    setState('success')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile) return
    setState('saving'); setMessage(null)
    try {
      const { profile: saved } = await updateSearchProfile(await session.token(), { terms: profile.terms })
      setProfile(saved); setState('success'); setMessage(`Search profile version ${saved.version} is active. No external search was started.`)
    } catch (error) {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to save the search profile.')
    }
  }

  async function clearSearchTerms() {
    if (!profile || !window.confirm('Clear every search term? This creates a new empty profile version. You can restore the original defaults at any time.')) return
    setState('saving'); setMessage(null)
    try {
      const { profile: saved } = await updateSearchProfile(await session.token(), { terms: [] })
      setProfile(saved); setSuggestions([]); setState('success'); setMessage(`Search profile version ${saved.version} is now empty. On-demand profile searches are paused until you add or restore terms.`)
    } catch (error) {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to clear the search profile.')
    }
  }

  async function restoreDefaultSearchTerms() {
    if (!window.confirm('Restore the original 24 approved default terms? This replaces the current profile with a new version.')) return
    setState('saving'); setMessage(null)
    try {
      const { profile: restored } = await resetSearchProfile(await session.token())
      setProfile(restored); setSuggestions([]); setState('success'); setMessage(`The original default terms were restored as search profile version ${restored.version}.`)
    } catch (error) {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to restore the default search profile.')
    }
  }

  async function generateSuggestions() {
    if (!profile || integration?.status !== 'READY_FOR_OWNER_SUGGESTIONS') return
    const trimmedFocus = focus.trim()
    if (trimmedFocus.length === 1) { setState('error'); setMessage('Optional focus must be at least two characters when supplied.'); return }
    setSuggesting(true); setMessage(null)
    try {
      const { result } = await suggestSearchTerms(await session.token(), trimmedFocus || null)
      setSuggestions(result.suggestions)
      setState('success')
      setMessage(result.suggestions.length
        ? `${result.suggestions.length} reviewable suggestion${result.suggestions.length === 1 ? '' : 's'} returned. Add only the terms you want, then save the profile.`
        : 'No new suggestions were returned for this profile. Your saved terms were not changed.')
    } catch (error) {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to request Abacus.AI suggestions.')
    } finally {
      setSuggesting(false)
    }
  }

  if (state === 'loading') return <section className="card surface-card mt-4"><div className="card-body p-4 text-secondary">Loading search profile…</div></section>
  if (!profile) return <section className="card surface-card mt-4"><div className="card-body p-4"><div className="alert alert-danger mb-0" role="alert">{message ?? 'The search profile is unavailable. Check the API and try again.'}</div></div></section>
  const isSaving = state === 'saving'
  const aiReady = integration?.status === 'READY_FOR_OWNER_SUGGESTIONS'
  return <section className="card surface-card mt-4"><div className="card-body p-4">
    <p className="eyebrow">Discovery query controls</p><h2 className="h5">Search profile</h2>
    <p className="small text-secondary">These versioned terms drive the owner-triggered source search in Opportunity Queue. They do not activate a crawler, scheduler, source connector, or automatic opportunity import. Search terms are inputs, not evidence that a project or client is real.</p>
    <form onSubmit={(event) => void save(event)}>
      <FormHelp>Use this form to maintain the approved searchable terms that guide manual discovery. Saving versions the local search profile; it does not crawl sources, run a search, or add opportunities.</FormHelp>
      <div className="vstack gap-2" aria-label="Search terms">
        {profile.terms.map((term, index) => <fieldset className="border rounded p-3" key={term.id}>
          <legend className="visually-hidden">Search term {index + 1}</legend>
          <div className="row g-2 align-items-end">
            <label className="col-lg-6 form-label mb-lg-0">Search term<input className="form-control" value={term.term} minLength={2} maxLength={120} required disabled={isSaving} onChange={(event) => replaceTerm(index, { ...term, term: event.target.value })} /></label>
            <label className="col-sm-5 col-lg-3 form-label mb-lg-0">Category<select className="form-select" value={term.category} disabled={isSaving} onChange={(event) => replaceTerm(index, { ...term, category: event.target.value as SearchTermCategory })}>{searchTermCategories.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
            <div className="col-sm-3 col-lg-2"><div className="form-check mb-2"><input className="form-check-input" id={`search-term-active-${term.id}`} type="checkbox" checked={term.active} disabled={isSaving} onChange={(event) => replaceTerm(index, { ...term, active: event.target.checked })} /><label className="form-check-label" htmlFor={`search-term-active-${term.id}`}>Active</label></div></div>
            <div className="col-lg-1 d-grid"><button className="btn btn-outline-danger" type="button" disabled={isSaving} aria-label={`Remove ${term.term || 'search term'}`} onClick={() => setProfile({ ...profile, terms: profile.terms.filter((_, currentIndex) => currentIndex !== index) })}>×</button></div>
          </div>
        </fieldset>)}
        {!profile.terms.length && <div className="alert alert-secondary small mb-0" role="status">This profile is empty. Add terms manually, restore the original defaults, or use AI suggestions before running a profile search.</div>}
      </div>
      <div className="d-flex flex-wrap align-items-center gap-2 mt-3"><button className="btn btn-outline-primary" type="button" disabled={isSaving} onClick={() => setProfile({ ...profile, terms: [...profile.terms, blankSearchTerm()] })}>Add search term</button><button className="btn btn-primary" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save search profile'}</button><button className="btn btn-outline-secondary" type="button" disabled={isSaving} onClick={() => void restoreDefaultSearchTerms()}>Restore original defaults</button><button className="btn btn-outline-danger" type="button" disabled={isSaving || !profile.terms.length} onClick={() => void clearSearchTerms()}>Clear all terms</button><span className="small text-secondary">Version {profile.version} · {profile.terms.filter((term) => term.active).length} active</span></div>
    </form>
    <div className="border-top mt-4 pt-4">
      <h3 className="h6">AI suggestions</h3>
      <p className="small text-secondary">Abacus.AI can return up to eight terms for owner review. It receives only the saved term list and optional focus below—never credentials, contacts, opportunities, or internal estimates. Suggestions do not alter this profile until you add and save them.</p>
      <label className="form-label w-100" htmlFor="search-profile-ai-focus">Optional focus<textarea className="form-control" id="search-profile-ai-focus" rows={2} maxLength={240} value={focus} disabled={!aiReady || suggesting} placeholder="Example: document automation for healthcare operations" onChange={(event) => setFocus(event.target.value)} /></label>
      {!aiReady && <div className="alert alert-secondary small mb-3" role="status">{integration?.message ?? 'Abacus.AI readiness is still being checked. No suggestion request can be sent.'}</div>}
      <button className="btn btn-outline-primary" type="button" disabled={!aiReady || suggesting} onClick={() => void generateSuggestions()}>{suggesting ? 'Requesting suggestions…' : 'Ask Abacus.AI for suggestions'}</button>
      {suggestions.length > 0 && <div className="mt-3" aria-live="polite"><h4 className="h6">Review before adding</h4><div className="vstack gap-2">{suggestions.map((suggestion) => <div className="border rounded p-3" key={`${suggestion.category}:${suggestion.term}`}><div className="d-flex flex-column flex-md-row gap-2 justify-content-between"><div><strong>{suggestion.term}</strong><span className="badge text-bg-light border ms-2">{searchTermCategoryLabels[suggestion.category]}</span><p className="small text-secondary mb-0 mt-1">{suggestion.rationale}</p></div><button className="btn btn-sm btn-outline-primary align-self-md-start" type="button" onClick={() => addSuggestion(suggestion)}>Add to profile</button></div></div>)}</div></div>}
    </div>
    {message && <div className={`alert alert-${state === 'error' ? 'danger' : 'success'} mt-3 mb-0`} role="status">{message}</div>}
  </div></section>
}

function DiscoveryControls({ session }: { session: OwnerSession }) {
  const [policy, setPolicy] = useState<DiscoveryPolicy | null>(null)
  const [state, setState] = useState<RequestState>('loading')
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => { void session.token().then(getDiscoveryPolicy).then(({ policy: loaded }) => { setPolicy(loaded); setState('idle') }).catch((error) => { setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to load discovery controls.') }) }, [session])
  function replaceSource(index: number, source: DiscoverySourcePlan) { if (policy) setPolicy({ ...policy, sources: policy.sources.map((current, currentIndex) => currentIndex === index ? source : current) }) }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!policy) return
    setState('saving'); setMessage(null)
    try {
      const { policy: saved } = await updateDiscoveryPolicy(await session.token(), { intendedCadence: policy.intendedCadence, monthlyCostCeilingUsd: policy.monthlyCostCeilingUsd, sources: policy.sources })
      setPolicy(saved); setState('success'); setMessage(`Discovery plan version ${saved.version} saved. Automatic discovery remains disabled.`)
    } catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to save discovery controls.') }
  }
  if (state === 'loading' || !policy) return <section className="card surface-card mt-4"><div className="card-body p-4 text-secondary">Loading discovery controls…</div></section>
  const addTemplate = (template: SourcePlanTemplate) => {
    if (policy.sources.some((source) => source.urlPattern === template.create().urlPattern)) {
      setMessage(`${template.label} is already in this unsaved discovery plan.`)
      return
    }
    setPolicy({ ...policy, sources: [...policy.sources, template.create()] })
    setMessage(`${template.label} added as manual-only. Save the discovery plan to record it.`)
  }
  return <section className="card surface-card mt-4"><div className="card-body p-4"><p className="eyebrow">Private-source governance</p><h2 className="h5">Discovery plan</h2><div className="alert alert-secondary small" role="status"><strong>Manual-only safeguard is active.</strong> Save the intended twice-daily cadence, budget, and source controls here. No scheduler, crawler, or external query is activated by this form.</div><div className="alert alert-info small" role="note"><strong>LinkedIn is human research only.</strong> Do not configure it for scraping, browser automation, an API connector, or Google Agent Search. A manually reviewed lead may be recorded with its factual evidence after permitted research.</div><form onSubmit={(event) => void save(event)}><div className="row g-3 align-items-end"><label className="col-md-6 form-label">Intended cadence<select className="form-select" value={policy.intendedCadence} disabled><option value="TWICE_DAILY">Twice daily after activation</option></select></label><label className="col-md-6 form-label">Overall monthly cost ceiling (USD)<input className="form-control" type="number" min="0" step="1" inputMode="decimal" value={policy.monthlyCostCeilingUsd ?? ''} onChange={(event) => setPolicy({ ...policy, monthlyCostCeilingUsd: event.target.value === '' ? null : Number(event.target.value) })} /></label></div><p className="small text-secondary mt-3 mb-2">Start with an approved template or add a corporate RFP path. Account-only sources may use a permitted notification or export, never a crawl. “Approved for preview” is available only to Google Agent Search sources and still does not start scheduled discovery.</p><div className="d-flex flex-wrap gap-2 mb-3">{sourceTemplates.map((template) => <button className="btn btn-sm btn-outline-secondary" type="button" key={template.label} onClick={() => addTemplate(template)} aria-label={`Add ${template.label} source plan`}>Add {template.label}</button>)}</div><div className="vstack gap-3">{policy.sources.map((source, index) => <SourcePlanEditor key={source.id} source={source} onChange={(next) => replaceSource(index, next)} onRemove={() => setPolicy({ ...policy, sources: policy.sources.filter((_, currentIndex) => currentIndex !== index) })} />)}</div><div className="d-flex flex-wrap gap-2 mt-3"><button className="btn btn-outline-primary" type="button" onClick={() => setPolicy({ ...policy, sources: [...policy.sources, blankSource()] })}>Add source plan</button><button className="btn btn-primary" type="submit" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save discovery plan'}</button><span className="small text-secondary align-self-center">Version {policy.version} · {policy.executionMode.replaceAll('_', ' ')}</span></div></form>{message && <div className={`alert alert-${state === 'error' ? 'danger' : 'success'} mt-3 mb-0`} role="status">{message}</div>}</div></section>
}

function SourcePlanEditor({ source, onChange, onRemove }: { source: DiscoverySourcePlan; onChange: (source: DiscoverySourcePlan) => void; onRemove: () => void }) {
  const change = <K extends keyof DiscoverySourcePlan>(key: K, value: DiscoverySourcePlan[K]) => onChange({ ...source, [key]: value })
  return <fieldset className="border rounded p-3"><legend className="float-none w-auto px-2 fs-6 mb-0">Source plan</legend><div className="row g-2"><label className="col-md-6 form-label">Source name<input className="form-control" value={source.name} onChange={(event) => change('name', event.target.value)} required /></label><label className="col-md-6 form-label">HTTPS site or path pattern<input className="form-control" type="url" value={source.urlPattern} onChange={(event) => change('urlPattern', event.target.value)} required /></label><label className="col-md-4 form-label">Category<select className="form-select" value={source.category} onChange={(event) => change('category', event.target.value as DiscoverySourcePlan['category'])}>{sourceCategories.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label className="col-md-4 form-label">Access method<select className="form-select" value={source.accessMethod} onChange={(event) => change('accessMethod', event.target.value as DiscoverySourcePlan['accessMethod'])}>{accessMethods.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label className="col-md-4 form-label">State<select className="form-select" value={source.state} onChange={(event) => change('state', event.target.value as DiscoverySourcePlan['state'])}>{sourceStates.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label className="col-md-8 form-label">Terms or authorization URL<input className="form-control" type="url" value={source.termsUrl ?? ''} onChange={(event) => change('termsUrl', event.target.value || null)} /></label><label className="col-md-4 form-label">Source monthly ceiling (USD)<input className="form-control" type="number" min="0" step="1" inputMode="decimal" value={source.monthlyCostCeilingUsd ?? ''} onChange={(event) => change('monthlyCostCeilingUsd', event.target.value === '' ? null : Number(event.target.value))} /></label><label className="col-12 form-label">Access and terms notes<textarea className="form-control" rows={2} value={source.notes ?? ''} onChange={(event) => change('notes', event.target.value || null)} /></label></div><button className="btn btn-sm btn-outline-danger mt-2" type="button" onClick={onRemove}>Remove source</button></fieldset>
}

type GooglePreviewResult = { id: string; title: string; url: string; snippet: string | null }

function sourceForUrl(url: string, sources: DiscoverySourcePlan[]) {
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

function previewDraft(result: GooglePreviewResult, source: DiscoverySourcePlan): DiscoveryDraft {
  const excerpt = result.snippet?.trim() || `Search preview result title: ${result.title}`
  return {
    source: {
      sourceType: source.category === 'PRIVATE_RFP' ? 'RFP' : source.category === 'MARKETPLACE' ? 'MARKETPLACE' : 'CONNECTOR',
      providerKey: source.name,
      externalId: `google-agent-search:${result.id}`,
      sourceUrl: result.url,
      evidenceExcerpt: excerpt,
    },
    opportunity: {
      title: result.title,
      needSummary: `${excerpt}\n\nUnverified: organization, budget, deadline, delivery model, and qualification facts. Confirm these from the source before saving.`,
      contractType: source.category,
    },
  }
}

function GooglePreview({ session, integration, onReview, onSaved }: { session: OwnerSession; integration: IntegrationStatus['googleAgentSearch'] | null; onReview: (draft: DiscoveryDraft) => void; onSaved: (opportunityId: string) => void }) {
  const [policy, setPolicy] = useState<DiscoveryPolicy | null>(null)
  const [query, setQuery] = useState('AI automation implementation partner')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<GooglePreviewResult[] | null>(null)
  const [suppressedExistingCount, setSuppressedExistingCount] = useState(0)
  const [savingResultId, setSavingResultId] = useState<string | null>(null)

  useEffect(() => {
    void session.token().then(getDiscoveryPolicy).then(({ policy: loaded }) => setPolicy(loaded)).catch(() => setPolicy(null))
  }, [session])

  const approvedSources = policy?.sources.filter((source) => source.state === 'APPROVED_FOR_PREVIEW' && source.accessMethod === 'GOOGLE_AGENT_SEARCH') ?? []
  const ready = integration?.status === 'READY_FOR_PREVIEW' && approvedSources.length > 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      const { preview } = await previewGoogleAgentSearch(await session.token(), query)
      setResults(preview.results)
      setSuppressedExistingCount(preview.suppressedExistingCount)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to preview Google Agent Search.')
    } finally {
      setSaving(false)
    }
  }
  async function saveToQueue(result: GooglePreviewResult) {
    setSavingResultId(result.id); setError(null)
    try {
      const { discovery } = await saveGoogleAgentSearchCandidate(await session.token(), result)
      setResults((current) => current?.filter((candidate) => candidate.url !== result.url) ?? null)
      setSuppressedExistingCount((current) => current + 1)
      onSaved(discovery.opportunityId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add this candidate to the opportunity queue.')
    } finally {
      setSavingResultId(null)
    }
  }

  return <section className="card surface-card mt-4"><div className="card-body p-4">
    <p className="eyebrow">Private-source discovery</p><h2 className="h5">Google Agent Search preview</h2>
    <p className="small text-secondary">Preview results are untrusted source material. The server limits returned URLs to approved source plans. “Add to opportunity queue” creates an editable internal Researching record immediately, with absent facts marked unverified. It never contacts a source or changes an external record.</p>
    <form className="row g-2" onSubmit={(event) => void submit(event)}>
      <div className="col-12"><FormHelp compact>Use this controlled preview to test one query against an approved, cost-capped source. It returns untrusted candidates for review only and never sends outreach or enables recurring discovery.</FormHelp></div>
      <label className="col-md-9 form-label mb-0">Search query<input className="form-control" value={query} onChange={(event) => setQuery(event.target.value)} minLength={2} maxLength={500} disabled={!ready || saving} /></label>
      <div className="col-md-3 d-grid align-self-end"><button className="btn btn-primary" disabled={!ready || saving}>{saving ? 'Searching…' : 'Preview search'}</button></div>
    </form>
    {!ready && <div className="alert alert-secondary small mt-3 mb-0">Preview requires a configured Agent Search app plus at least one source marked “Approved for preview” with a terms URL and cost ceiling. No external search is active.</div>}
    {error && <div className="alert alert-danger small mt-3 mb-0" role="alert">{error}</div>}
    {results && <div className="mt-3"><h3 className="h6">Preview results</h3>{suppressedExistingCount > 0 && <div className="alert alert-info small">{suppressedExistingCount} result{suppressedExistingCount === 1 ? '' : 's'} already saved in the opportunity queue {suppressedExistingCount === 1 ? 'was' : 'were'} hidden.</div>}{results.length ? <div className="list-group">{results.map((result) => {
      const source = sourceForUrl(result.url, approvedSources)
      return <div className="list-group-item" key={result.id}>
        <a className="link-body-emphasis text-decoration-none" href={result.url} target="_blank" rel="noreferrer"><strong className="d-block">{result.title}</strong></a>
        {result.snippet && <small className="text-secondary d-block mt-1">{result.snippet}</small>}
        <small className="text-secondary d-block mt-1 text-break">{result.url}</small>
        <div className="mt-2 d-flex flex-wrap gap-2"><button className="btn btn-sm btn-primary" type="button" disabled={!source || savingResultId !== null} onClick={() => void saveToQueue(result)}>{savingResultId === result.id ? 'Adding…' : 'Add to opportunity queue'}</button><button className="btn btn-sm btn-outline-secondary" type="button" disabled={!source || savingResultId !== null} onClick={() => source && onReview(previewDraft(result, source))}>Review details first</button></div>
      </div>
    })}</div> : <p className="text-secondary mb-0">No approved-source results are indexed for this query yet. A newly added website can take time to index; try again later or adjust the approved query. No record has been created.</p>}</div>}
  </div></section>
}
